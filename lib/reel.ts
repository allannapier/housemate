/** The social video: a slow pan across each room, vertical, with its before wiped away. */
import { cornerMark } from "./exportImage";

export const REEL = { width: 1080, height: 1920, fps: 30 };

const HOLD = 1.1; // the before
const WIPE = 0.8;
const SHOW = 2.5; // the after
const PLAIN = 3.2; // a room with no before

export interface Segment {
  start: number;
  length: number;
  reveal: boolean;
}

export function reelPlan(rooms: { reveal: boolean }[]): Segment[] {
  let start = 0;
  return rooms.map(({ reveal }) => {
    const segment = { start, length: reveal ? HOLD + WIPE + SHOW : PLAIN, reveal };
    start += segment.length;
    return segment;
  });
}

export const reelLength = (plan: Segment[]) => plan.reduce((sum, s) => sum + s.length, 0);

/** What is on screen at `t` seconds: which room, how far wiped to the after, and how far panned. */
export function momentAt(plan: Segment[], t: number) {
  let index = plan.findIndex((s) => t < s.start + s.length);
  if (index < 0) index = plan.length - 1;
  const { start, length, reveal } = plan[index];
  const into = Math.max(0, Math.min(length, t - start));
  return { index, wipe: reveal ? Math.max(0, Math.min(1, (into - HOLD) / WIPE)) : 1, pan: into / length };
}

/**
 * The part of a picture to show so that it fills the frame. A landscape room is much wider
 * than a phone screen, so the pan crosses most of it.
 */
export function panCrop(imageWidth: number, imageHeight: number, pan: number) {
  const zoom = 1 + 0.08 * pan;
  const shape = REEL.width / REEL.height;
  const width = Math.min(imageWidth, imageHeight * shape) / zoom;
  const height = width / shape;
  return {
    x: (imageWidth - width) * (0.15 + 0.7 * pan),
    y: (imageHeight - height) / 2,
    width,
    height,
  };
}

export interface Slide {
  name: string;
  /** Shown first, then wiped away. */
  before?: HTMLImageElement;
  after: HTMLImageElement;
  /** "AI-staged" or "Example", or empty for a photo as taken. */
  mark: string;
}

export function drawReel(ctx: CanvasRenderingContext2D, slides: Slide[], plan: Segment[], t: number) {
  const { index, wipe, pan } = momentAt(plan, t);
  const slide = slides[index];
  const { width, height } = REEL;
  const draw = (img: HTMLImageElement) => {
    const crop = panCrop(img.width, img.height, pan);
    ctx.drawImage(img, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
  };

  draw(slide.after);
  if (slide.before && wipe < 1) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(width * wipe, 0, width * (1 - wipe), height);
    ctx.clip();
    draw(slide.before);
    ctx.restore();
    if (wipe > 0) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(width * wipe - 4, 0, 8, height);
    }
  }

  ctx.fillStyle = "rgba(18, 26, 43, 0.65)";
  ctx.fillRect(0, height - 300, width, 140);
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = "800 64px system-ui, sans-serif";
  const before = !!slide.before && wipe < 0.5;
  ctx.fillText(before ? `${slide.name} · Before` : slide.name, width / 2, height - 230, width - 80);
  if (!before && slide.mark) cornerMark(ctx, slide.mark, width - 32, height - 32, 36);
}
