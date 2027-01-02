"use client";

import { useEffect, useRef, useState } from "react";
import { openAudio, type Audio } from "@/lib/audio";
import {
  audioMessage,
  fromBase64,
  OUTPUT_RATE,
  readMessage,
  runCalls,
  setupMessage,
  socketUrl,
  toBase64,
  videoMessage,
  type Ask,
} from "@/lib/live";
import { shownPicture, shownVersion, type Project } from "@/lib/projects";
import Icon from "./Icon";
import Thumb from "./Thumb";

const LIMIT = 9 * 60_000;
const SETUP_LIMIT = 20_000;
const FRAME_EDGE = 1024;
/** The photo that gets changed is kept bigger than what is sent to the live model. */
const STILL_EDGE = 2048;

const NO_START = "Couldn’t start listening. Please try again.";

interface Events {
  live: () => void;
  /** What they are saying, as much of it as has been heard. */
  heard: (text: string) => void;
  /** A change has been asked for, with a photo of the view. */
  ask: (ask: Ask, still: string) => void;
  /** It stopped by itself, not because stop() was called. */
  ended: (why: string) => void;
}

function cameraError(err: unknown): string {
  const name = (err as Error)?.name;
  if (name === "NotAllowedError") return "Allow the camera and microphone for this site, then try again.";
  if (name === "NotFoundError") return "This device has no camera or microphone to use.";
  return "Couldn’t use the camera and microphone. Close other apps using them and try again.";
}

/** One session: camera, microphone, speaker and socket, all released together by stop(). */
function openSession(video: HTMLVideoElement, { mic, speaker }: Audio, on: Events) {
  let stopped = false;
  let ready = false;
  let stream: MediaStream | undefined;
  let socket: WebSocket | undefined;
  let lock: WakeLockSentinel | undefined;
  let setupTimer: number | undefined;
  let limitTimer: number | undefined;
  let frameTimer: number | undefined;

  // Speech waiting to be played, so that it can be dropped.
  const queued = new Set<AudioBufferSourceNode>();
  let playAt = 0;
  let heard = "";
  let turnOver = false;

  const canvas = document.createElement("canvas");

  /** The camera's view now, its long edge at most `edge`. */
  function frame(edge: number, quality: number): string {
    const { videoWidth, videoHeight } = video;
    const scale = Math.min(1, edge / Math.max(videoWidth, videoHeight));
    canvas.width = Math.round(videoWidth * scale);
    canvas.height = Math.round(videoHeight * scale);
    canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  }

  const still = () => (video.videoWidth ? frame(STILL_EDGE, 0.9) : undefined);

  function hush() {
    queued.forEach((source) => source.stop());
    queued.clear();
    playAt = 0;
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    document.removeEventListener("visibilitychange", onHidden);
    window.removeEventListener("pagehide", onLeave);
    window.clearTimeout(setupTimer);
    window.clearTimeout(limitTimer);
    window.clearInterval(frameTimer);
    hush();
    socket?.close();
    stream?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    mic.close().catch(() => {});
    speaker.close().catch(() => {});
    lock?.release().catch(() => {});
  }

  function fail(why: string) {
    if (stopped) return;
    stop();
    on.ended(why);
  }

  const onLeave = () => fail("Stopped because the screen locked or you left the app.");
  const onHidden = () => {
    if (document.visibilityState === "hidden") onLeave();
  };

  const send = (message: string) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(message);
  };

  /** Show Gemini what the camera sees. */
  const look = () => {
    if (video.videoWidth) send(videoMessage(frame(FRAME_EDGE, 0.7).split(",")[1]));
  };

  function play(data: string) {
    const bytes = fromBase64(data);
    const samples = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
    const buffer = speaker.createBuffer(1, samples.length || 1, OUTPUT_RATE);
    const channel = buffer.getChannelData(0);
    samples.forEach((sample, i) => (channel[i] = sample / 32768));
    const source = speaker.createBufferSource();
    source.buffer = buffer;
    source.connect(speaker.destination);
    playAt = Math.max(playAt, speaker.currentTime);
    source.start(playAt);
    playAt += buffer.duration;
    queued.add(source);
    source.onended = () => queued.delete(source);
  }

  function receive(raw: string) {
    const message = readMessage(raw);
    if (message.ready && !ready) {
      ready = true;
      window.clearTimeout(setupTimer);
      limitTimer = window.setTimeout(() => fail("You’ve reached the 9 minute limit."), LIMIT);
      frameTimer = window.setInterval(look, 1000);
      look();
      on.live();
    }
    if (message.interrupted) hush();
    message.audio.forEach(play);
    if (message.heard) {
      heard = turnOver ? message.heard : heard + message.heard;
      turnOver = false;
      on.heard(heard.trim());
    }
    if (message.turnComplete) turnOver = true;
    if (message.calls.length) {
      const view = still();
      const { reply, ask } = runCalls(message.calls, !!view);
      send(reply);
      if (ask && view) on.ask(ask, view);
    }
    if (message.goAway) fail("Google ended the session.");
  }

  async function run() {
    if (mic.state === "closed") return fail(NO_START);
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
    } catch (err) {
      fail(cameraError(err));
      return;
    }
    // Stopped while the phone was still asking for permission.
    if (stopped) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    stream.getTracks().forEach((track) => (track.onended = () => fail("The camera or microphone stopped.")));
    video.srcObject = stream;
    video.play().catch(() => {});
    setupTimer = window.setTimeout(() => fail(NO_START), SETUP_LIMIT);

    await mic.audioWorklet.addModule("/tour-mic.js");
    const worklet = new AudioWorkletNode(mic, "tour-mic");
    worklet.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      if (ready) send(audioMessage(toBase64(new Uint8Array(e.data))));
    };
    // It is silent; connecting it to the output is what keeps it running.
    mic.createMediaStreamSource(stream).connect(worklet).connect(mic.destination);

    // Asked for last: the token only lets us connect for a minute.
    const res = await fetch("/api/tour/token", { method: "POST" }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (stopped) return;
    if (!res?.ok || !data?.token) {
      fail(data?.error ?? NO_START);
      return;
    }

    socket = new WebSocket(socketUrl(data.token));
    socket.binaryType = "arraybuffer";
    socket.onopen = () => send(setupMessage(data.model));
    socket.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      if (stopped) return;
      try {
        receive(typeof e.data === "string" ? e.data : new TextDecoder().decode(e.data));
      } catch (err) {
        console.error("live message failed", err);
        fail("Something went wrong, so it stopped.");
      }
    };
    // A socket error is always followed by this, which carries the reason.
    socket.onclose = ({ code, reason }) => {
      if (stopped) return;
      console.warn("live socket closed", code, reason);
      if (/quota|exhausted/i.test(reason)) fail("Gemini is busy right now. Wait a minute and try again.");
      else fail(ready ? "The connection to Gemini dropped." : NO_START);
    };
  }

  document.addEventListener("visibilitychange", onHidden);
  window.addEventListener("pagehide", onLeave);
  navigator.wakeLock
    ?.request("screen")
    .then((sentinel) => {
      if (stopped) sentinel.release().catch(() => {});
      else lock = sentinel;
    })
    .catch(() => {});
  run().catch((err) => {
    console.error("live session failed to start", err);
    fail(NO_START);
  });

  return { stop, still };
}

interface Props {
  /** Started by the tap that opened this screen. */
  audio?: Audio;
  /** The project the last change or photo went to. */
  project?: Project;
  busy: boolean;
  error?: string;
  onAsk: (ask: Ask, still: string) => void;
  /** Take photo: keep this view to change. */
  onPhoto: (still: string) => void;
  onOpen: () => void;
  onDone: () => void;
  onBack: () => void;
}

export default function Talk(props: Props) {
  const { project, busy, error, onOpen, onDone, onBack } = props;
  const [phase, setPhase] = useState<"starting" | "live" | "ended">("starting");
  const [why, setWhy] = useState("");
  const [heard, setHeard] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const session = useRef<ReturnType<typeof openSession> | null>(null);
  /** The session outlives renders, so it calls the props as they are by then. */
  const latest = useRef(props);
  latest.current = props;

  function start(audio = openAudio()) {
    session.current?.stop();
    const ended = (reason: string) => {
      setWhy(reason);
      setPhase("ended");
    };
    setWhy("");
    setHeard("");
    setPhase("starting");
    if (!audio) return ended(NO_START);
    try {
      session.current = openSession(video.current!, audio, {
        live: () => setPhase("live"),
        heard: setHeard,
        ask: (ask, still) => latest.current.onAsk(ask, still),
        ended,
      });
    } catch {
      ended(NO_START);
    }
  }

  useEffect(() => {
    // A tick later, so that an effect run twice in development opens one session.
    const timer = window.setTimeout(() => start(latest.current.audio));
    return () => {
      window.clearTimeout(timer);
      session.current?.stop();
    };
    // start only uses refs and state setters.
  }, []);

  const version = project && shownVersion(project);
  const takePhoto = () => {
    const still = session.current?.still();
    if (still) props.onPhoto(still);
  };

  return (
    <div className="talk">
      <video ref={video} muted playsInline aria-label="Your camera" />
      <header className="bar">
        <button className="iconbtn solid" aria-label="End and go back" onClick={onBack}>
          <Icon name="close" />
        </button>
        <div className="title">
          <span className="pill" role="status">
            <i className={phase} />
            {phase === "starting" ? "Connecting…" : phase === "live" ? "Listening" : "Stopped"}
          </span>
        </div>
        <span className="iconbtn" aria-hidden />
      </header>
      <div className="grow" />
      <div className="over">
        {why ? (
          <p className="cap" role="alert">{why}</p>
        ) : heard ? (
          <p className="cap">
            <span>You</span>“{heard}”
          </p>
        ) : (
          <p className="cap">Point at what you’d like to change and say how, such as “make the door navy”.</p>
        )}
        {project && (
          <button className="made" aria-label="Open the new design" onClick={onOpen}>
            <Thumb className="art" picture={shownPicture(project)} />
            <span role="status">
              <b>{busy ? "Drawing your idea…" : error ? "That didn’t work" : version ? "Design ready" : "Photo kept"}</b>
              <span className="muted small">
                {busy ? "Carry on meanwhile" : (error ?? (version ? "Tap to compare and refine" : "Now say what to change"))}
              </span>
            </span>
            <Icon name="next" size={20} />
          </button>
        )}
        {!project && error && <p className="cap" role="alert">{error}</p>}
        <div className="two">
          {phase === "ended" ? (
            <button className="btn sec" onClick={() => start()}>Try again</button>
          ) : (
            <button className="btn sec" disabled={phase !== "live"} onClick={takePhoto}>
              <Icon name="camera" size={20} />
              Take photo
            </button>
          )}
          <button className="btn" onClick={onDone}>Done</button>
        </div>
        <p className="foot">Camera and voice go to Google while this is on.</p>
      </div>
    </div>
  );
}
