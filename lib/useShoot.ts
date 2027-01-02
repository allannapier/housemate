/** The shoot on screen, and the cleaning of it, which carries on while other screens are open. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Found } from "./gemini"; // types only: it is server code
import { deletePhoto, pictureSize, savePhoto, showPhoto, toJpeg } from "./photos";
import { roomFrom } from "./home";
import {
  addDesign,
  chosenShot,
  cleanedOf,
  closestRatio,
  designBase,
  emptyShoot,
  setCleaned,
  undoDesign,
  variantOf,
  withoutLastDesign,
  type Mode,
  type Picture,
  type Room,
  type Shoot,
  type Style,
  type Product,
} from "./shoot";
import type { HouseRecord } from "./types";
import { uid } from "./types";

const DEVICE_KEY = "showhome-shoot";
/** A demo's shoot stays in its tab. */
const DEMO_KEY = "showhome-demo-shoot";

/** The data URL or bundled drawing behind a picture. */
export async function pictureUrl(picture: Picture): Promise<string | undefined> {
  return picture.url ?? showPhoto(picture.id);
}

function load(key: string, demoId?: string): Shoot {
  try {
    const saved = JSON.parse((demoId ? sessionStorage : localStorage).getItem(key) ?? "null");
    const shoot = demoId ? (saved?.id === demoId ? saved.shoot : null) : saved;
    if (Array.isArray(shoot?.rooms)) return shoot as Shoot;
  } catch {
    /* unreadable: start fresh */
  }
  return emptyShoot();
}

/** What Gemini is told about a room, from the records made of it. */
export function roomFacts(room: Pick<Room, "name">, records: HouseRecord[]) {
  // Records use the usual name, so a "Second bedroom" takes the "Bedroom" ones.
  const names = [room.name, roomFrom(room.name)].map((n) => n.toLowerCase()).filter(Boolean);
  const here = records.filter((r) => names.includes(r.room.toLowerCase()));
  return {
    room: room.name,
    // Fixed things that must still be there afterwards.
    keep: here.filter((r) => r.kind !== "place").map((r) => r.name),
    defects: here.flatMap((r) => r.issues?.map((i) => i.title) ?? []),
  };
}

/** Send a still to be cleaned, and get the cleaned picture back as a data URL. */
export async function requestCleaned(
  source: string,
  facts: ReturnType<typeof roomFacts> & { mode: Mode; style: Style; request?: string },
  signal?: AbortSignal
): Promise<string> {
  const [head, imageBase64] = (await toJpeg(source)).split(",");
  const res = await fetch("/api/clean", {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...facts, imageBase64, mimeType: head.slice(5, head.indexOf(";")) }),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data?.imageBase64) throw new Error(data?.error ?? "Couldn’t clean that photo. Please try again.");
  return `data:${data.mimeType};base64,${data.imageBase64}`;
}

const asUpload = (url: string) => ({ mimeType: url.slice(5, url.indexOf(";")), imageBase64: url.split(",")[1] });

/** Send a photo and a change to it, with any pictures of the exact thing wanted. */
export async function requestDesign(
  source: string,
  { room, request, items = [] }: { room: string; request: string; items?: string[] },
  signal?: AbortSignal
): Promise<{ picture: string; found?: Found }> {
  const photo = await toJpeg(source);
  const size = await pictureSize(photo);
  const res = await fetch("/api/remodel", {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...asUpload(photo),
      room,
      request,
      items: items.map(asUpload),
      aspectRatio: closestRatio(size.width, size.height),
    }),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data?.imageBase64) throw new Error(data?.error ?? "Couldn’t make that change. Please try again.");
  return { picture: `data:${data.mimeType};base64,${data.imageBase64}`, found: data.found };
}

export function useShoot(account?: string, demoId?: string) {
  const key = demoId ? DEMO_KEY : account ? `${DEVICE_KEY}:${account}` : DEVICE_KEY;
  const [shoot, setShoot] = useState<Shoot | null>(null);
  const latest = useRef<Shoot | null>(null);
  /** "shot:variant" for each picture being made. */
  const [busy, setBusy] = useState<string[]>([]);
  const running = useRef(new Set<string>());
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** By design id. Search results are shown while the app is open, and not stored. */
  const [found, setFound] = useState<Record<string, Found>>({});
  const noteFound = useCallback((id: string, search: Found) => setFound((f) => ({ ...f, [id]: search })), []);

  useEffect(() => {
    // Storage only exists in the browser, so load after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShoot(load(key, demoId));
  }, [key, demoId]);

  useEffect(() => {
    latest.current = shoot;
    if (!shoot) return;
    try {
      if (demoId) sessionStorage.setItem(key, JSON.stringify({ id: demoId, shoot }));
      else localStorage.setItem(key, JSON.stringify(shoot));
    } catch {
      /* storage unavailable */
    }
  }, [shoot, key, demoId]);

  /** Clean a room's chosen still. Returns false if it failed. */
  const clean = useCallback(async (room: Room, records: HouseRecord[]): Promise<boolean> => {
    const shot = chosenShot(room);
    const variant = variantOf(room);
    const job = `${shot.id}:${variant}`;
    const stillThere = () => latest.current?.rooms.flatMap((r) => r.shots).find((s) => s.id === shot.id);
    // Already on its way, or removed: nothing to pay for.
    if (running.current.has(job) || !stillThere()) return true;
    running.current.add(job);
    setBusy([...running.current]);
    setErrors(({ [room.id]: _, ...rest }) => rest);
    try {
      const source = await pictureUrl(shot);
      if (!source) throw new Error("That photo is no longer on this device.");
      const cleaned = await requestCleaned(source, {
        ...roomFacts(room, records),
        mode: room.mode,
        style: room.style,
        request: shot.ask,
      });

      const id = uid();
      await savePhoto(id, cleaned).catch(() => {
        throw new Error("Couldn’t save the picture on this device. Free some space and try again.");
      });
      const still = stillThere();
      if (!still) {
        await deletePhoto(id).catch(() => {});
        return true;
      }
      const old = still.cleaned[variant];
      if (old && !old.url) deletePhoto(old.id).catch(() => {});
      latest.current = setCleaned(latest.current!, shot.id, variant, { id });
      setShoot((s) => s && setCleaned(s, shot.id, variant, { id }));
      return true;
    } catch (err) {
      setErrors((e) => ({ ...e, [room.id]: (err as Error).message }));
      return false;
    } finally {
      running.current.delete(job);
      setBusy([...running.current]);
    }
  }, []);

  /**
   * Make a change to a room's photo, on top of any already made. `again` swaps the last change
   * for another go at it, and keeps it if that fails. Returns false if it failed.
   */
  const remodel = useCallback(
    async (room: Room, request: string, items: string[], again = false, product?: Product): Promise<boolean> => {
      const shot = chosenShot(room);
      const job = `${shot.id}:design`;
      const stillThere = () => latest.current?.rooms.flatMap((r) => r.shots).find((s) => s.id === shot.id);
      if (running.current.has(job) || !stillThere()) return false;
      running.current.add(job);
      setBusy([...running.current]);
      setErrors(({ [`design:${room.id}`]: _, ...rest }) => rest);
      try {
        const from = again ? withoutLastDesign(room) : room;
        const source = await pictureUrl(designBase(from));
        if (!source) throw new Error("That photo is no longer on this device.");
        const made = await requestDesign(source, { room: room.name, request, items });

        const id = uid();
        await savePhoto(id, made.picture).catch(() => {
          throw new Error("Couldn’t save the picture on this device. Free some space and try again.");
        });
        if (!stillThere()) {
          await deletePhoto(id).catch(() => {});
          return true;
        }
        if (made.found) noteFound(id, made.found);
        const add = (s: Shoot) => addDesign(again ? undoDesign(s, shot.id) : s, shot.id, { id, request, product });
        const replaced = again ? stillThere()?.designs?.at(-1) : undefined;
        if (replaced) deletePhoto(replaced.id).catch(() => {});
        latest.current = add(latest.current!);
        setShoot((s) => s && add(s));
        return true;
      } catch (err) {
        setErrors((e) => ({ ...e, [`design:${room.id}`]: (err as Error).message }));
        return false;
      } finally {
        running.current.delete(job);
        setBusy([...running.current]);
      }
    },
    [noteFound]
  );

  /** Take back a room's last change. */
  const undo = useCallback((room: Room) => {
    const shot = chosenShot(room);
    const last = shot.designs?.at(-1);
    if (!last || !latest.current) return;
    deletePhoto(last.id).catch(() => {});
    latest.current = undoDesign(latest.current, shot.id);
    setShoot((s) => s && undoDesign(s, shot.id));
  }, []);

  /**
   * Every room without a picture, one at a time, as it is by then. Stops at the first
   * that fails, as the rest would likely fail too.
   */
  const cleanAll = useCallback(
    async (records: HouseRecord[]) => {
      for (const { id } of latest.current?.rooms ?? []) {
        const room = latest.current?.rooms.find((r) => r.id === id);
        if (room && !cleanedOf(room) && !(await clean(room, records))) break;
      }
    },
    [clean]
  );

  return { shoot, setShoot, busy, errors, clean, cleanAll, remodel, undo, found, noteFound };
}
