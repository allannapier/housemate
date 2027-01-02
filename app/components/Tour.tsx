"use client";

import { useEffect, useRef, useState } from "react";
import {
  audioMessage,
  cancelCalls,
  fromBase64,
  INPUT_RATE,
  newLog,
  OUTPUT_RATE,
  readMessage,
  runCalls,
  setupMessage,
  sharpness,
  socketUrl,
  toBase64,
  videoMessage,
  type Capture,
  type CleanJob,
} from "@/lib/live";
import { filmedRooms, nameRoom, offer, pin, wouldKeep, type FilmedRoom } from "@/lib/frames";
import { ROOM_NAMES } from "@/lib/shoot";
import { isCleaning, type TourClean } from "@/lib/useTourCleans";
import BeforeAfter from "./showhome/BeforeAfter";
import GeminiNote from "./GeminiNote";
import Sources from "./Sources";
import Icon from "./Icon";

const TOUR_LIMIT = 9 * 60_000;
const SETUP_LIMIT = 20_000;
const FRAME_EDGE = 1024;
/** Room stills are kept bigger than what is sent to the live model. */
const STILL_EDGE = 2048;
/** One frame a second, so the still is the sharpest of the last few seconds. */
const RECENT_FRAMES = 4;

const NO_START = "Couldn’t start the tour. Please try again.";

interface Events {
  live: () => void;
  caption: (text: string) => void;
  /** The room being filmed has been named. */
  room: (name: string) => void;
  /** Everything captured so far, after a change. */
  things: (things: Capture[]) => void;
  /** A photo has been taken to be cleaned. */
  clean: (job: CleanJob) => void;
  /** The tour stopped by itself, not because stop() was called. */
  ended: (why: string) => void;
}

function cameraError(err: unknown): string {
  const name = (err as Error)?.name;
  if (name === "NotAllowedError") return "Allow the camera and microphone for this site, then try again.";
  if (name === "NotFoundError") return "This device has no camera or microphone to use.";
  return "Couldn’t use the camera and microphone. Close other apps using them and try again.";
}

/** One tour: camera, microphone, speaker and socket, all released together by stop(). */
function openSession(video: HTMLVideoElement, on: Events) {
  // Audio has to be started by the tap itself, or the phone blocks it.
  const mic = new AudioContext({ sampleRate: INPUT_RATE });
  const speaker = new AudioContext({ sampleRate: OUTPUT_RATE });
  mic.resume().catch(() => {});
  speaker.resume().catch(() => {});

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
  let caption = "";
  let turnOver = false;
  let log = newLog();

  const canvas = document.createElement("canvas");
  const small = document.createElement("canvas");
  const frames: { url: string; score: number }[] = [];
  const full = document.createElement("canvas");
  let rooms: FilmedRoom[] = [];
  /** The photos taken to be cleaned. */
  const toClean: CleanJob[] = [];

  /** The camera's view now, at the size room stills are kept. */
  function fullStill(): string {
    const { videoWidth, videoHeight } = video;
    const scale = Math.min(1, STILL_EDGE / Math.max(videoWidth, videoHeight));
    full.width = Math.round(videoWidth * scale);
    full.height = Math.round(videoHeight * scale);
    full.getContext("2d")!.drawImage(video, 0, 0, full.width, full.height);
    return full.toDataURL("image/jpeg", 0.9);
  }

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

  const onLeave = () => fail("The tour stopped because the screen locked or you left the app.");
  const onHidden = () => {
    if (document.visibilityState === "hidden") onLeave();
  };

  const send = (message: string) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(message);
  };

  function capture() {
    const { videoWidth, videoHeight } = video;
    if (!videoWidth) return;
    const scale = Math.min(1, FRAME_EDGE / Math.max(videoWidth, videoHeight));
    canvas.width = Math.round(videoWidth * scale);
    canvas.height = Math.round(videoHeight * scale);
    canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", 0.75);

    small.width = 320;
    small.height = Math.round((320 * canvas.height) / canvas.width);
    const context = small.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(canvas, 0, 0, small.width, small.height);
    const score = sharpness(context.getImageData(0, 0, small.width, small.height).data, small.width);
    frames.push({ url, score });
    if (frames.length > RECENT_FRAMES) frames.shift();
    const at = Date.now();
    // Encoding a big still is work, so only when it will be kept.
    if (wouldKeep(rooms, log.room, score, at)) rooms = offer(rooms, log.room, { url: fullStill(), score, at });

    // On a slow connection, drop frames rather than let the voice fall behind.
    if ((socket?.bufferedAmount ?? 0) < 1_000_000) send(videoMessage(url.split(",")[1]));
  }

  function play(data: string) {
    const bytes = fromBase64(data);
    const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
    if (!pcm.length) return;
    const buffer = speaker.createBuffer(1, pcm.length, OUTPUT_RATE);
    buffer.getChannelData(0).set(Float32Array.from(pcm, (v) => v / 0x8000));
    const source = speaker.createBufferSource();
    source.buffer = buffer;
    source.connect(speaker.destination);
    playAt = Math.max(playAt, speaker.currentTime);
    source.start(playAt);
    playAt += buffer.duration;
    queued.add(source);
    source.onended = () => queued.delete(source);
  }

  function changeLog(next: typeof log) {
    const moved = next.room !== log.room;
    log = next;
    if (!moved) return;
    if (log.room) rooms = nameRoom(rooms, log.room);
    on.room(log.room);
  }

  /** The shutter button. Returns the room the view was kept for. */
  function shutter(): string {
    if (!ready || !video.videoWidth) return "";
    const kept = pin(rooms, log.room, { url: fullStill(), score: 0, at: Date.now() });
    rooms = kept.rooms;
    return kept.name;
  }

  function receive(raw: string) {
    const message = readMessage(raw);
    if (message.ready && !ready) {
      ready = true;
      window.clearTimeout(setupTimer);
      limitTimer = window.setTimeout(() => fail("The tour reached its 9 minute limit."), TOUR_LIMIT);
      frameTimer = window.setInterval(capture, 1000);
      capture();
      on.live();
    }
    if (message.interrupted) hush();
    message.audio.forEach(play);
    if (message.caption) {
      caption = turnOver ? message.caption : caption + message.caption;
      turnOver = false;
      on.caption(caption);
    }
    if (message.turnComplete) turnOver = true;
    if (message.calls.length) {
      const still = [...frames].sort((a, b) => b.score - a.score)[0]?.url;
      // A fresh full-size photo, not a frame from a few seconds ago.
      const asked = message.calls.some((c) => c.name === "clean_photo" || c.name === "remodel_photo") && video.videoWidth;
      const done = runCalls(log, message.calls, still, asked ? fullStill() : undefined);
      changeLog(done.log);
      on.things(log.things);
      send(done.reply);
      if (done.clean) {
        const kept = pin(rooms, done.clean.room, { url: done.clean.still, score: 0, at: Date.now() });
        rooms = kept.rooms;
        const job = { ...done.clean, room: kept.name };
        toClean.push(job);
        on.clean(job);
      }
    }
    if (message.cancelled.length) {
      changeLog(cancelCalls(log, message.cancelled));
      on.things(log.things);
    }
    if (message.goAway) fail("Google ended the session.");
  }

  async function run() {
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
        console.error("tour message failed", err);
        fail("Something went wrong, so the tour stopped.");
      }
    };
    // A socket error is always followed by this, which carries the reason.
    socket.onclose = ({ code, reason }) => {
      if (stopped) return;
      console.warn("tour socket closed", code, reason);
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
    console.error("tour failed to start", err);
    fail(NO_START);
  });

  /** The rooms to offer. A photo being cleaned is always among them, and is the one offered. */
  function offered() {
    return filmedRooms(rooms).map(({ name, frames }) => {
      const asked = toClean.filter((c) => c.room === name).map((c) => c.still);
      const urls = frames.map((f) => f.url);
      // Later photos of the room may have pushed it out.
      urls.push(...asked.filter((still) => !urls.includes(still)));
      const chosen = Math.max(0, urls.indexOf(asked[asked.length - 1]));
      return { id: name, name, urls, chosen };
    });
  }

  return { stop, shutter, rooms: offered };
}

/** A room as filmed, waiting to be checked. */
export interface Filmed {
  id: string;
  name: string;
  urls: string[];
  /** Which of the stills to use. */
  chosen: number;
}

interface Props {
  /** What has been captured and not yet saved. Held by the page, so the back button can't lose it. */
  things: Capture[];
  rooms: Filmed[];
  onRooms: (rooms: Filmed[]) => void;
  saving: boolean;
  /** Why saving failed. */
  error: string | null;
  onThings: (things: Capture[]) => void;
  /** The photos asked to be cleaned, oldest first. */
  cleans: TourClean[];
  onClean: (job: CleanJob) => void;
  /** Add the history entry for a running tour, so that Back ends it. */
  onStart: () => void;
  onSave: () => void;
  onClose: () => void;
}

export default function Tour(props: Props) {
  const { things, rooms, cleans, saving, error, onThings, onRooms, onClean, onStart, onSave, onClose } = props;
  const [phase, setPhase] = useState<"intro" | "starting" | "live" | "ended">("intro");
  const [why, setWhy] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const session = useRef<ReturnType<typeof openSession> | null>(null);
  const [room, setRoom] = useState("");
  const [kept, setKept] = useState("");
  const running = useRef(false);
  const wasLive = useRef(false);

  /** End a running tour: to Check and save if it got going, else back to the start. */
  function finish(reason: string | null, byBack = false) {
    if (!running.current) return;
    running.current = false;
    session.current?.stop();
    if (wasLive.current && session.current) {
      onRooms(session.current.rooms());
    }
    setWhy(reason);
    setPhase(wasLive.current ? "ended" : "intro");
    // Back has already left the entry Start added; otherwise remove it. Not at once,
    // because this can run as the page is closing.
    if (!byBack) {
      window.setTimeout(() => {
        if (window.history.state?.view?.live) window.history.back();
      });
    }
  }

  useEffect(() => {
    const onBack = () => finish(null, true);
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("popstate", onBack);
      session.current?.stop();
    };
    // finish only uses refs and state setters, so the first one does for good.
  }, []);

  function start() {
    onStart();
    onThings([]);
    onRooms([]);
    setRoom("");
    setKept("");
    running.current = true;
    wasLive.current = false;
    setWhy(null);
    setCaption("");
    setPhase("starting");
    try {
      session.current = openSession(video.current!, {
        live: () => {
          wasLive.current = true;
          setPhase("live");
        },
        caption: setCaption,
        room: setRoom,
        things: onThings,
        clean: onClean,
        ended: finish,
      });
    } catch {
      finish(NO_START);
    }
  }

  const active = phase === "starting" || phase === "live";
  const review = phase === "ended";
  const changeRoom = (id: string, patch: Partial<Filmed>) =>
    onRooms(rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const takePhoto = () => {
    const to = session.current?.shutter();
    if (to) setKept(`Kept a photo of ${to}.`);
  };
  const latestClean = cleans[cleans.length - 1];
  const cleanFor = (r: Filmed) => cleans.find((c) => c.still === r.urls[r.chosen]);
  // Saving waits, so that a picture on its way isn't lost.
  const pending = cleans.filter((c) => isCleaning(c) && rooms.some((r) => r.urls.includes(c.still)));
  const cleaning = !!pending.length;
  const drawing = pending.some((c) => c.mode === "design");
  const change = (number: number, patch: Partial<Capture>) =>
    onThings(things.map((t) => (t.number === number ? { ...t, ...patch } : t)));

  return (
    <>
      <div className="tour" hidden={!active}>
        <video ref={video} muted playsInline aria-label="Your camera" />
        <div className="tour-over">
          {phase === "starting" && <p className="caption" role="status">Connecting to Gemini…</p>}
          {phase === "live" && (
            <p className="caption" aria-live="polite">
              {caption || "Say which room you’re in, or “tidy this up” to clean what you see. Hold the phone sideways."}
            </p>
          )}
          {room && <p className="filming">Filming: {room}</p>}
          {kept && <p className="filming" role="status">{kept}</p>}
          {latestClean && (
            <p className="filming" role="status">
              {isCleaning(latestClean)
                ? latestClean.mode === "design"
                  ? `Drawing your idea for ${latestClean.room}…`
                  : `Cleaning your photo of ${latestClean.room}…`
                : latestClean.error ||
                  `${latestClean.mode === "design" ? "Your idea is ready for" : "Cleaned"} ${latestClean.room}. End the tour to see it.`}
            </p>
          )}
          <SavedList things={things} />
          <button className="btn sec" onClick={takePhoto} disabled={phase !== "live"}>
            <Icon name="camera" />
            Take photo
          </button>
          <button className="btn" onClick={() => finish(null)}>End tour</button>
        </div>
      </div>

      {!active && (
        <div className="screen">
          <header className="bar tight">
            <button className="iconbtn" aria-label="Close" onClick={onClose}>
              <Icon name="close" />
            </button>
            <h2>{review ? "Check and save" : "Film my home"}</h2>
            <span className="iconbtn" aria-hidden />
          </header>
          <main>
            {why && <p className="error" role="alert">{why}</p>}
            {!review ? (
              <>
                <p>Walk room to room. Talking is optional: “this is the kitchen”, “clear the table” or “try a blue sofa there”.</p>
                <p className="muted">
                  Your camera and voice go to Google while you film. Room photos stay on this phone until you clean them.
                </p>
                <GeminiNote>Live tour by Gemini</GeminiNote>
              </>
            ) : !things.length && !rooms.length ? (
              <p className="muted">Nothing to save.</p>
            ) : (
              <>
                {!!rooms.length && (
                  <ul className="filmed" aria-label="Rooms to save">
                    {rooms.map((r) => (
                      <li className="room" key={r.id}>
                        <div className="roomhead">
                          <input
                            className="roomname"
                            aria-label="Room name"
                            list="filmed-names"
                            maxLength={60}
                            value={r.name}
                            onChange={(e) => changeRoom(r.id, { name: e.target.value })}
                          />
                          <button
                            className="iconbtn muted"
                            aria-label={`Remove ${r.name || "room"}`}
                            onClick={() => onRooms(rooms.filter((o) => o.id !== r.id))}
                          >
                            <Icon name="close" size={20} />
                          </button>
                        </div>
                        <RoomPhoto name={r.name} url={r.urls[r.chosen]} clean={cleanFor(r)} />
                        {r.urls.length > 1 && (
                          <div className="shots">
                            {r.urls.map((url, i) => (
                              <button
                                key={i}
                                className={`shot ${i === r.chosen ? "on" : ""}`}
                                aria-label={`Use shot ${i + 1}`}
                                aria-pressed={i === r.chosen}
                                onClick={() => changeRoom(r.id, { chosen: i })}
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img className="cover" src={url} alt="" />
                              </button>
                            ))}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <datalist id="filmed-names">
                  {ROOM_NAMES.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
                {!!things.length && (
                    <ul className="list" aria-label="Things to save">
                      {things.map((thing) => (
                        <li className="row capture" key={thing.number}>
                          <span className="thumb">
                            {thing.still ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img className="cover" src={thing.still} alt={thing.name} />
                            ) : (
                              <span className="noimg">
                                <Icon name="camera" />
                              </span>
                            )}
                          </span>
                          <div className="fact">
                            <input
                              aria-label="Name"
                              placeholder="Name"
                              maxLength={80}
                              value={thing.name}
                              onChange={(e) => change(thing.number, { name: e.target.value })}
                            />
                            <input
                              className="small"
                              aria-label="Room"
                              placeholder="Room"
                              maxLength={60}
                              value={thing.room}
                              onChange={(e) => change(thing.number, { room: e.target.value })}
                            />
                            {(thing.location || thing.note) && (
                              <span className="muted small">{[thing.location, thing.note].filter(Boolean).join(" · ")}</span>
                            )}
                          </div>
                          <button
                            className="iconbtn muted"
                            aria-label={`Remove ${thing.name || "item"}`}
                            onClick={() => onThings(things.filter((t) => t.number !== thing.number))}
                          >
                            <Icon name="close" size={20} />
                          </button>
                        </li>
                      ))}
                    </ul>
                )}
              </>
            )}
            {error && <p className="error" role="alert">{error}</p>}
          </main>
          <footer className="dock">
            {review && (things.length || rooms.length) ? (
              <button
                className="btn"
                onClick={onSave}
                disabled={saving || cleaning || things.some((t) => !t.name.trim()) || rooms.some((r) => !r.name.trim())}
              >
                <Icon name="check" />
                {cleaning ? (drawing ? "Drawing…" : "Cleaning…") : "Save all"}
              </button>
            ) : (
              <button className="btn" onClick={start}>{review ? "Start again" : "Start"}</button>
            )}
          </footer>
        </div>
      )}
    </>
  );
}

/** A filmed photo, with the cleaned one beside it if it was asked for. */
function RoomPhoto({ name, url, clean }: { name: string; url: string; clean?: TourClean }) {
  const design = clean?.mode === "design";
  if (clean?.after) {
    return (
      <>
        <BeforeAfter before={url} after={clean.after} name={name} mark={design ? "Design idea" : "AI-staged"} />
        {clean.found && <Sources {...clean.found} />}
      </>
    );
  }
  return (
    <>
      <div className="stage">
        <div className="compare">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={`${name} photo`} />
        </div>
        {clean && isCleaning(clean) && (
          <div className="reading" role="status">
            <span className="spinner" />
            {design ? "Gemini is drawing your idea…" : "Gemini is cleaning this room…"}
          </div>
        )}
      </div>
      {clean?.error && <p className="error" role="alert">{clean.error}</p>}
    </>
  );
}

function SavedList({ things }: { things: Capture[] }) {
  const list = useRef<HTMLUListElement>(null);
  // Keep the newest in view.
  useEffect(() => {
    list.current?.scrollTo(0, list.current.scrollHeight);
  }, [things]);

  if (!things.length) return null;
  return (
    <ul className="savedlist" aria-label="Saved on this tour" ref={list}>
      {things.map((s) => (
        <li className="saved" key={s.number}>
          {s.still ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={s.still} alt={s.name} />
          ) : (
            <Icon name="check" />
          )}
          <span>
            <b>{s.name}</b>
            <span className="muted small">{[s.room, s.location, s.note].filter(Boolean).join(" · ")}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
