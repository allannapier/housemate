/** Pictures as they leave the app: marked as AI-staged where they are, sized, named and shared. */

const XMP_HEADER = "http://ns.adobe.com/xap/1.0/\0";

/** The IPTC way of saying a picture was altered by a generative model, read by photo sites. */
const XMP = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia">
<dc:description><rdf:Alt><rdf:li xml:lang="x-default">AI-staged</rdf:li></rdf:Alt></dc:description>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;

/** Write "AI-staged" into a JPEG's metadata. Anything that isn't a JPEG comes back as it was. */
export function tagAiStaged(jpeg: Uint8Array): Uint8Array<ArrayBuffer> {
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

export function fileName(number: number, room: string, mark: string, ext = "jpg"): string {
  const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return [String(number).padStart(2, "0"), slug(room) || "room", slug(mark)].filter(Boolean).join("-") + "." + ext;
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

/**
 * One picture to send out. `mark` is drawn in the corner, `aiStaged` is written in the
 * file, and `shape` (width over height) crops the middle out for a post.
 */
export async function renderPhoto(
  src: string,
  { mark, aiStaged, shape }: { mark: string; aiStaged: boolean; shape?: number }
): Promise<Uint8Array<ArrayBuffer>> {
  const img = await loadPicture(src);
  const wide = shape ? Math.min(img.width, img.height * shape) : img.width;
  const high = shape ? wide / shape : img.height;
  const canvas = document.createElement("canvas");
  // Posts are 1080 across.
  canvas.width = shape ? 1080 : Math.round(wide);
  canvas.height = shape ? Math.round(1080 / shape) : Math.round(high);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, (img.width - wide) / 2, (img.height - high) / 2, wide, high, 0, 0, canvas.width, canvas.height);
  if (mark) {
    const size = Math.max(14, Math.round(canvas.width / 48));
    cornerMark(ctx, mark, canvas.width - size, canvas.height - size, size);
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn’t make the picture."))), "image/jpeg", 0.92)
  );
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return aiStaged ? tagAiStaged(bytes) : bytes;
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
