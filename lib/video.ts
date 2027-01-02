/** Play the reel onto a canvas in real time and record it. Browser only. */
import { drawReel, REEL, reelLength, reelPlan, type Slide } from "./reel";

const TYPES = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
const FAILED = "Couldn’t make the video on this phone. Share the picture instead.";

export function recordReel(
  slides: Slide[],
  name: string,
  onProgress: (percent: number) => void
): { done: Promise<File>; cancel: () => void } {
  let cancel = () => {};
  const done = new Promise<File>((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = REEL.width;
    canvas.height = REEL.height;
    const type = typeof MediaRecorder === "undefined" ? undefined : TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    if (!type || !canvas.captureStream) {
      reject(new Error("This browser can’t make video. Share the picture instead."));
      return;
    }
    const plan = reelPlan(slides.map((s) => ({ reveal: !!s.before })));
    const ctx = canvas.getContext("2d")!;
    drawReel(ctx, slides, plan, 0);
    const stream = canvas.captureStream(REEL.fps);
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
    } catch {
      reject(new Error(FAILED));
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
      reject(new Error(why));
    };
    // Frames stop being drawn when the page is hidden, which would freeze the video.
    const hidden = () => {
      if (document.visibilityState === "hidden") abandon("Keep this screen open while the video is made.");
    };
    recorder.onerror = () => abandon(FAILED);
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const mime = type.split(";")[0];
      resolve(new File(chunks, `${name}.${mime.split("/")[1]}`, { type: mime }));
    };
    document.addEventListener("visibilitychange", hidden);
    cancel = () => abandon("Stopped.");

    const total = reelLength(plan);
    const start = performance.now();
    const tick = () => {
      if (stopped) return;
      const t = (performance.now() - start) / 1000;
      drawReel(ctx, slides, plan, Math.min(t, total));
      onProgress(Math.min(100, Math.round((100 * t) / total)));
      if (t >= total) end();
      else frame = requestAnimationFrame(tick);
    };
    try {
      recorder.start();
    } catch {
      abandon(FAILED);
      return;
    }
    frame = requestAnimationFrame(tick);
  });
  return { done, cancel: () => cancel() };
}
