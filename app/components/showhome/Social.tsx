"use client";

import { useEffect, useRef, useState } from "react";
import { canShare, download, loadPicture } from "@/lib/exportImage";
import { drawReel, REEL, reelLength, reelPlan, type Slide } from "@/lib/reel";
import Icon from "../Icon";
import { CopyButton, Photos } from "./Exports";
import type { RoomPictures } from "./usePictures";

const TYPES = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];

function caption(pictures: RoomPictures[]) {
  const cleaned = pictures.some((p) => p.mark === "AI-staged");
  const rooms = pictures.map((p) => p.name.toLowerCase()).join(", ");
  return [`Room tour: ${rooms}.`, cleaned ? "Tidied with AI. Photos are AI-staged." : "", "#roomtour #home"]
    .filter(Boolean)
    .join("\n");
}

export default function Social({ pictures, onBack }: { pictures: RoomPictures[] | null; onBack: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [slides, setSlides] = useState<Slide[]>();
  const [progress, setProgress] = useState<number | null>(null);
  const [video, setVideo] = useState<{ file: File; url: string }>();
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef<() => void>(() => {});
  const plan = slides && reelPlan(slides.map((s) => ({ reveal: !!s.before })));

  useEffect(() => {
    if (!pictures) return;
    let live = true;
    Promise.all(
      pictures
        .filter((p) => p.after || p.before)
        .map(async (p): Promise<Slide> => ({
          name: p.name,
          before: p.after && p.before ? await loadPicture(p.before) : undefined,
          after: await loadPicture((p.after ?? p.before)!),
          mark: p.mark,
        }))
    ).then(
      (loaded) => live && setSlides(loaded),
      () => live && setError("Couldn’t open the photos.")
    );
    return () => {
      live = false;
    };
  }, [pictures]);

  // The first frame stands in until the video is made.
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx && slides?.length) drawReel(ctx, slides, reelPlan(slides.map((s) => ({ reveal: !!s.before }))), 2);
  }, [slides]);

  useEffect(() => () => cancel.current(), []);
  useEffect(() => () => void (video && URL.revokeObjectURL(video.url)), [video]);

  /** Play the reel onto the canvas in real time and record it. */
  function make() {
    const el = canvas.current;
    if (!el || !slides?.length || !plan) return;
    const type = typeof MediaRecorder === "undefined" ? undefined : TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    if (!type || !el.captureStream) {
      setError("This browser can’t make video. Download the photos instead.");
      return;
    }
    const ctx = el.getContext("2d")!;
    drawReel(ctx, slides, plan, 0);
    const stream = el.captureStream(REEL.fps);
    const failed = "Couldn’t make the video on this phone. Download the photos instead.";
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
    } catch {
      setError(failed);
      return;
    }
    const chunks: Blob[] = [];
    let frame = 0;
    let stopped = false;
    const end = () => {
      stopped = true;
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", hidden);
      if (recorder.state !== "inactive") recorder.stop();
      stream.getTracks().forEach((t) => t.stop());
    };
    /** Stop without keeping what was recorded. */
    const abandon = (why: string) => {
      recorder.onstop = null;
      end();
      setProgress(null);
      setError(why);
    };
    // Frames stop being drawn when the page is hidden, which would freeze the video.
    const hidden = () => {
      if (document.visibilityState === "hidden") abandon("Keep this screen open while the video is made.");
    };
    recorder.onerror = () => abandon(failed);
    document.addEventListener("visibilitychange", hidden);
    cancel.current = () => {
      recorder.onstop = null;
      end();
    };
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const mime = type.split(";")[0];
      const file = new File(chunks, `room-tour.${mime.split("/")[1]}`, { type: mime });
      setVideo({ file, url: URL.createObjectURL(file) });
      setProgress(null);
    };

    const total = reelLength(plan);
    const start = performance.now();
    const tick = () => {
      if (stopped) return;
      const t = (performance.now() - start) / 1000;
      drawReel(ctx, slides, plan, Math.min(t, total));
      setProgress(Math.min(100, Math.round((100 * t) / total)));
      if (t >= total) end();
      else frame = requestAnimationFrame(tick);
    };
    setError(null);
    setVideo(undefined);
    setProgress(0);
    try {
      recorder.start();
    } catch {
      abandon(failed);
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  const text = pictures ? caption(pictures) : "";

  return (
    <div className="screen">
      <header className="bar tight">
        <button className="iconbtn" aria-label="Back" onClick={onBack}>
          <Icon name="back" />
        </button>
        <h2>Social pack</h2>
        <span className="iconbtn" aria-hidden />
      </header>
      <main>
        <div className="reel">
          <canvas ref={canvas} width={REEL.width} height={REEL.height} hidden={!!video} />
          {video && <video src={video.url} controls playsInline aria-label="Your room tour video" />}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {progress !== null && (
          <p className="muted small centred" role="status">Making your video… {progress}%. Keep this screen open.</p>
        )}
        {video ? (
          <div className="pair">
            <button className="btn sec" onClick={() => download([video.file])}>Download video</button>
            {canShare([video.file]) && (
              <button className="btn" onClick={() => navigator.share({ files: [video.file] }).catch(() => {})}>
                Share video
              </button>
            )}
          </div>
        ) : (
          <button className="btn" disabled={!slides?.length || progress !== null} onClick={make}>
            <Icon name="video" />
            Make video{plan ? ` (${Math.round(reelLength(plan))}s)` : ""}
          </button>
        )}
        {text && (
          <section className="copy" aria-label="Caption">
            <div className="copyhead">
              <h2>Caption</h2>
              <CopyButton text={text} what="caption" />
            </div>
            <p className="prose">{text}</p>
          </section>
        )}
        <h2>Photos for posts</h2>
        {pictures && <Photos pictures={pictures} mark shape={4 / 5} />}
      </main>
    </div>
  );
}
