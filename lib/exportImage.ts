/** Pictures as they leave the app: marked as design ideas, named and shared. */

const XMP_HEADER = "http://ns.adobe.com/xap/1.0/\0";

/** The IPTC way of saying a picture was altered by a generative model, read by photo sites. */
const XMP = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia">
<dc:description><rdf:Alt><rdf:li xml:lang="x-default">Design idea, made with AI</rdf:li></rdf:Alt></dc:description>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;

/** Say in a JPEG's metadata that AI made it. Anything that isn't a JPEG comes back as it was. */
export function tagAiMade(jpeg: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(jpeg);
  if (copy[0] !== 0xff || copy[1] !== 0xd8) return copy;
  const body = new TextEncoder().encode(XMP_HEADER + XMP);
  const length = body.length + 2;
  // A JFIF header has to stay first.
  const at = copy[2] === 0xff && copy[3] === 0xe0 ? 4 + ((copy[4] << 8) | copy[5]) : 2;
  const out = new Uint8Array(copy.length + body.length + 4);
  out.set(copy.subarray(0, at));
  out.set([0xff, 0xe1, length >> 8, length & 0xff], at);
  out.set(body, at + 4);
  out.set(copy.subarray(at), at + 4 + body.length);
  return out;
}

export const DESIGN_MARK = "Design idea";

export function fileName(project: string, what: string, ext = "jpg"): string {
  const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug(project) || "project"}-${slug(what)}.${ext}`;
}

export const loadPicture = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn’t open a photo."));
    img.src = src;
  });

/** A small label in the bottom-right corner. */
export function cornerMark(ctx: CanvasRenderingContext2D, text: string, right: number, bottom: number, size: number) {
  ctx.font = `700 ${size}px system-ui, sans-serif`;
  const width = ctx.measureText(text).width + size;
  const height = size * 1.7;
  ctx.fillStyle = "rgba(18, 26, 43, 0.65)";
  ctx.fillRect(right - width, bottom - height, width, height);
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(text, right - width / 2, bottom - height / 2);
}

const toFileBytes = async (canvas: HTMLCanvasElement) => {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn’t make the picture."))), "image/jpeg", 0.92)
  );
  return tagAiMade(new Uint8Array(await blob.arrayBuffer()));
};

const markSize = (width: number) => Math.max(14, Math.round(width / 40));

/** The new look on its own, marked in the corner. */
export async function renderDesign(src: string): Promise<Uint8Array<ArrayBuffer>> {
  const img = await loadPicture(src);
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const size = markSize(canvas.width);
  cornerMark(ctx, DESIGN_MARK, canvas.width - size, canvas.height - size, size);
  return toFileBytes(canvas);
}

/** One picture: the original on the left, the design on the right, each labelled. */
export async function renderSideBySide(before: string, after: string): Promise<Uint8Array<ArrayBuffer>> {
  const [a, b] = await Promise.all([loadPicture(before), loadPicture(after)]);
  // Both sides take the design's shape; the original is cropped to fit if it differs.
  const width = Math.min(1440, b.width);
  const height = Math.round((width * b.height) / b.width);
  const gap = Math.round(width / 120);
  const canvas = document.createElement("canvas");
  canvas.width = width * 2 + gap;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const size = markSize(width);
  [a, b].forEach((img, i) => {
    const scale = Math.max(width / img.width, height / img.height);
    const w = width / scale;
    const h = height / scale;
    const left = i * (width + gap);
    ctx.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, left, 0, width, height);
    cornerMark(ctx, i ? DESIGN_MARK : "Before", left + width - size, height - size, size);
  });
  return toFileBytes(canvas);
}

export const canShare = (files: File[]) => !!files.length && !!navigator.canShare?.({ files });

export function download(files: File[]) {
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    // Not at once: some browsers are still reading it.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
