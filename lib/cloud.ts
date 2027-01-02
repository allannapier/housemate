/** The browser's side of saved homes. */
import { ACCOUNT_HEADER } from "./accountHeader";
import type { Changes, Entries } from "./changes";
import { loadPhoto, savePhoto } from "./photos";
import type { HouseRecord } from "./types";

export class CloudError extends Error {
  constructor(public status: number) {
    super(`Saved home request failed: ${status}`);
  }
}

async function call(account: string, url: string, init: RequestInit = {}, seconds = 30): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set(ACCOUNT_HEADER, encodeURIComponent(account));
  const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(seconds * 1000) });
  if (!res.ok) throw new CloudError(res.status);
  return res;
}

/** Send what changed here and get the whole home back. */
export async function syncHome(account: string, sent: Changes): Promise<Entries> {
  const res = await call(account, "/api/home", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sent),
  });
  return (await res.json()) as Entries;
}

/** Photos go up before the cards that show them, so another device never gets a card without its picture. */
export async function uploadPhotos(account: string, put: HouseRecord[], saved: HouseRecord[]) {
  const there = new Set(saved.map((r) => r.photoId));
  for (const id of new Set(put.map((r) => r.photoId))) {
    if (!id || there.has(id)) continue;
    const url = await loadPhoto(id).catch(() => undefined);
    if (!url) continue; // lost from this device: the card still saves
    const photo = await (await fetch(url)).blob();
    try {
      await call(account, `/api/photos/${id}`, { method: "PUT", body: photo }, 90);
    } catch (err) {
      // A photo the server will never take must not hold up everything else.
      if (!(err instanceof CloudError && [413, 415].includes(err.status))) throw err;
    }
  }
}

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

/** Fetch a photo taken on another device and keep it here. */
export async function downloadPhoto(account: string, id: string): Promise<string> {
  const url = await dataUrl(await (await call(account, `/api/photos/${id}`, {}, 60)).blob());
  await savePhoto(id, url).catch(() => {});
  return url;
}
