/**
 * Photos are kept on this device in IndexedDB, because localStorage is too small. A signed-in
 * home's are saved online as well (lib/cloud.ts).
 */

import type { Box } from "./types";

export interface Photo {
  /** The copy sent to Gemini: large enough to keep small print legible. */
  base64: string;
  mimeType: string;
  /** The smaller copy that is shown and saved. */
  url: string;
  /** The file as taken, for cropping a closer look. */
  original: string;
}

const ANALYSIS_EDGE = 2048;
const STORED_EDGE = 1280;

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = src;
  });

/** Draw part of an image as a JPEG, its long edge at most `edge` pixels. */
function jpeg(img: HTMLImageElement, edge: number, quality: number, region?: Box): string {
  const { x, y, w, h } = region ?? { x: 0, y: 0, w: 1, h: 1 };
  const width = w * img.width;
  const height = h * img.height;
  // A crop may be enlarged a little, which gives small print more of the model's attention.
  const scale = Math.min(region ? 2 : 1, edge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")!.drawImage(img, x * img.width, y * img.height, width, height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

const data = (url: string) => url.split(",")[1];

const readFile = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

/**
 * Any picture the browser can open, redrawn as a JPEG no bigger than Gemini needs.
 * Redrawing also drops what the camera wrote into the file, such as where it was taken.
 */
export async function toJpeg(src: string, edge = ANALYSIS_EDGE): Promise<string> {
  return jpeg(await loadImage(src), edge, 0.9);
}

export async function pictureSize(src: string): Promise<{ width: number; height: number }> {
  const { width, height } = await loadImage(src);
  return { width, height };
}

/** A picture of a thing to add, small enough to send. Throws if the browser can't open it. */
export const itemPhoto = async (file: File): Promise<string> => toJpeg(await readFile(file), 1024);

/** A room photo from a file, ready to keep. Throws if the browser can't open it. */
export const roomPhoto = async (file: File): Promise<string> => toJpeg(await readFile(file));

/** Make the copy for reading and the smaller copy for keeping, both in the browser. */
export async function readPhoto(file: File): Promise<Photo> {
  const original = await readFile(file);
  const asIs = { url: original, mimeType: file.type || "image/jpeg", base64: data(original), original };

  try {
    const img = await loadImage(original);
    const long = Math.max(img.width, img.height);
    const small = file.size < 1_000_000;
    const sendAsIs = long <= ANALYSIS_EDGE && small;
    return {
      original,
      base64: sendAsIs ? asIs.base64 : data(jpeg(img, ANALYSIS_EDGE, 0.9)),
      mimeType: sendAsIs ? asIs.mimeType : "image/jpeg",
      url: long <= STORED_EDGE && small ? original : jpeg(img, STORED_EDGE, 0.85),
    };
  } catch {
    // The browser cannot decode it (e.g. HEIC); send it as it is.
    return asIs;
  }
}

/**
 * The part of the photo holding a label, cut from the full-resolution file, with a margin.
 * Falls back to the whole photo when there is no usefully small region.
 */
export async function closerLook(photo: Photo, box?: Box): Promise<{ base64: string; mimeType: string }> {
  if (box && box.w * box.h < 0.5) {
    try {
      const img = await loadImage(photo.original);
      const x = Math.max(0, box.x - box.w * 0.15);
      const y = Math.max(0, box.y - box.h * 0.15);
      const region = { x, y, w: Math.min(1 - x, box.w * 1.3), h: Math.min(1 - y, box.h * 1.3) };
      return { base64: data(jpeg(img, ANALYSIS_EDGE, 0.92, region)), mimeType: "image/jpeg" };
    } catch {
      /* use the whole photo */
    }
  }
  return { base64: photo.base64, mimeType: photo.mimeType };
}

let database = "housemate";

/** A demo's photos are kept apart from the real home's. Choose before reading or saving any. */
export function choosePhotoStore(demo: boolean) {
  database = demo ? "housemate-demo" : "housemate";
}

function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("photos");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("photos", mode);
      const request = run(tx.objectStore("photos"));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onabort = tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

export const savePhoto = (id: string, url: string) => withStore("readwrite", (s) => s.put(url, id));
export const loadPhoto = (id: string) => withStore<string | undefined>("readonly", (s) => s.get(id));
export const deletePhoto = (id: string) => withStore("readwrite", (s) => s.delete(id));

type Download = (id: string) => Promise<string>;
let download: Download | undefined;
const downloading = new Map<string, Promise<string | undefined>>();

/** Where to get a photo this device doesn't have. Only a signed-in home has somewhere. */
export function setPhotoSource(source?: Download) {
  download = source;
}

const hasPhoto = async (id: string) => (await withStore("readonly", (s) => s.count(id))) > 0;

/** Make sure this device has a copy, without reading one it already has. */
export async function keepPhoto(id: string) {
  if (!(await hasPhoto(id))) await showPhoto(id);
}

/** A photo from this device, or from the saved home if it was taken on another one. */
export function showPhoto(id: string): Promise<string | undefined> {
  let wanted = downloading.get(id);
  if (!wanted) {
    wanted = loadPhoto(id)
      .catch(() => undefined)
      .then((url) => url ?? download?.(id))
      .finally(() => downloading.delete(id));
    downloading.set(id, wanted);
  }
  return wanted;
}
