/** The projects on this device, and the drawing of changes, which carries on across screens. */
import { useCallback, useEffect, useRef, useState } from "react";
import { EXAMPLE_ID, exampleProject } from "./example";
import type { Found } from "./gemini"; // types only: it is server code
import type { Look } from "./look";
import type { Named } from "./naming"; // types only: it is server code
import { choosePhotoStore, deletePhoto, pictureSize, savePhoto, loadPhoto, toJpeg } from "./photos";
import {
  addVersion,
  closestRatio,
  fromShoot,
  itemsIn,
  newProject,
  orphans,
  removeVersion,
  retried,
  versionOf,
  type Item,
  type Picture,
  type Product,
  type Project,
  type Version,
} from "./projects";
import { uid } from "./types";

const STORE = { device: "showhome-projects", demo: "showhome-demo-projects" };
/** Where rooms were kept before projects. It is read once and left as it is. */
const OLD_STORE = { device: "showhome-shoot", demo: "showhome-demo-shoot" };

/** The data URL or bundled drawing behind a picture. */
export async function pictureUrl(picture: Picture): Promise<string | undefined> {
  return picture.url ?? loadPhoto(picture.id);
}

/** A picture of an exact thing, to go with a change. */
export interface Attached {
  key: string;
  kind: "picture" | "screenshot" | "product";
  /** A JPEG data URL. */
  url: string;
  product?: Product;
  /** Set when it is already stored, as on another go at a change. */
  picture?: Picture;
}

export interface Change {
  request: string;
  items: Attached[];
}

function load(account?: string, demoId?: string): Project[] {
  const read = (keys: typeof STORE) => {
    try {
      const key = demoId ? keys.demo : account ? `${keys.device}:${account}` : keys.device;
      const saved = JSON.parse((demoId ? sessionStorage : localStorage).getItem(key) ?? "null");
      return demoId ? (saved?.id === demoId ? saved.data : null) : saved;
    } catch {
      return null; // unreadable: start fresh
    }
  };
  const projects = read(STORE);
  if (Array.isArray(projects)) return projects as Project[];
  // A demo's old rooms were filed under another name, and a demo lasts a day: not worth moving.
  return demoId ? [] : fromShoot(read(OLD_STORE));
}

const asUpload = (url: string) => ({ mimeType: url.slice(5, url.indexOf(";")), imageBase64: url.split(",")[1] });

async function post(url: string, body: unknown, fallback: string) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data) throw new Error(data?.error ?? fallback);
  return data;
}

const NO_CHANGE = "Couldn’t make that change. Please try again.";

/** Send a photo and a change to it, and get the changed photo back with a name for the change. */
export async function requestDesign(
  source: string,
  { subject, request, items, have }: { subject: string; request: string; items: Attached[]; have: string[] }
): Promise<Named & { picture: string; found?: Found }> {
  const photo = await toJpeg(source);
  const size = await pictureSize(photo);
  const data = await post(
    "/api/remodel",
    {
      ...asUpload(photo),
      subject,
      request,
      items: items.map((i) => ({ ...asUpload(i.url), name: i.product?.title })),
      have,
      aspectRatio: closestRatio(size.width, size.height),
    },
    NO_CHANGE
  );
  if (!data.imageBase64) throw new Error(NO_CHANGE);
  return { ...data, picture: `data:${data.mimeType};base64,${data.imageBase64}` };
}

const FULL = "Couldn’t save the picture on this device. Free some space and try again.";

const store = async (url: string) => {
  const id = uid();
  await savePhoto(id, url).catch(() => {
    throw new Error(FULL);
  });
  return id;
};

const drop = (ids: string[]) => ids.forEach((id) => deletePhoto(id).catch(() => {}));

export function useProjects(account?: string, demoId?: string) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const latest = useRef<Project[]>([]);
  /** How many changes are on their way, by project. */
  const [busy, setBusy] = useState<Record<string, number>>({});
  /** Projects whose photo Gemini is still looking at. */
  const [looking, setLooking] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** By version id. Search results are shown while the app is open, and not stored. */
  const [found, setFound] = useState<Record<string, Found>>({});
  const queue = useRef(new Map<string, Promise<unknown>>());

  useEffect(() => {
    // Storage only exists in the browser, so load after the first render.
    choosePhotoStore(!!demoId);
    latest.current = load(account, demoId);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProjects(latest.current);
  }, [account, demoId]);

  useEffect(() => {
    if (!projects) return;
    try {
      if (demoId) sessionStorage.setItem(STORE.demo, JSON.stringify({ id: demoId, data: projects }));
      else localStorage.setItem(account ? `${STORE.device}:${account}` : STORE.device, JSON.stringify(projects));
    } catch {
      /* storage unavailable */
    }
  }, [projects, account, demoId]);

  const apply = useCallback((change: (list: Project[]) => Project[]) => {
    latest.current = change(latest.current);
    setProjects(latest.current);
  }, []);
  const get = useCallback((id: string) => latest.current.find((p) => p.id === id), []);
  const update = useCallback(
    (id: string, change: (project: Project) => Project) => apply((list) => list.map((p) => (p.id === id ? change(p) : p))),
    [apply]
  );

  /** Name a new photo and find things to suggest for it. Without an answer it simply has neither. */
  const look = useCallback(
    async (id: string, url: string) => {
      setLooking((ids) => [...ids, id]);
      try {
        const seen: Look = await post("/api/look", asUpload(await toJpeg(url, 1024)), "");
        // What the owner has said meanwhile stands.
        update(id, (p) => ({ ...p, name: p.name || seen.name, what: p.what ?? seen.what, ideas: p.ideas ?? seen.ideas }));
      } catch {
        /* the photo is still theirs to change */
      } finally {
        setLooking((ids) => ids.filter((other) => other !== id));
      }
    },
    [update]
  );

  /** Start a project from a photo. Throws if it can't be stored. */
  const create = useCallback(
    async (url: string, name = ""): Promise<string> => {
      const project = newProject({ id: await store(url) }, name);
      apply((list) => [project, ...list]);
      if (!name) look(project.id, url);
      return project.id;
    },
    [apply, look]
  );

  const draw = useCallback(
    async (id: string, { request, items }: Change, retry?: string): Promise<boolean> => {
      const project = get(id);
      const old = project && retry ? versionOf(project, retry) : undefined;
      if (!project || (retry && !old)) return false;
      // Another go starts where the first did; a new change is made to what is on screen.
      const from = old ? old.from : project.shown;
      const stored: string[] = [];
      setErrors(({ [id]: _, ...rest }) => rest);
      try {
        const source = await pictureUrl(versionOf(project, from) ?? project.photo);
        if (!source) throw new Error("That photo is no longer on this device.");
        const made = await requestDesign(source, {
          subject: project.name,
          request,
          items,
          have: itemsIn(project, from).map((i) => i.name),
        });

        const picture = await store(made.picture);
        stored.push(picture);
        const added: Item[] = [];
        for (const [i, item] of items.entries()) {
          let kept = item.picture;
          if (!kept) {
            kept = { id: await store(item.url) };
            stored.push(kept.id);
          }
          const name = item.product?.title ?? made.things.find((t) => t.item === i + 1)?.name ?? "Your picture";
          added.push({ name, product: item.product, picture: kept });
        }
        const extra = made.things.filter((t) => t.item < 1 || t.item > items.length).map(({ name }) => ({ name }));

        const before = get(id);
        if (!before) {
          drop(stored); // deleted while it was being drawn
          return true;
        }
        const version: Version = { id: picture, from, name: made.name, request, items: [...added, ...extra], gone: made.gone };
        const after = old ? retried(before, old.id, version) : addVersion(before, version);
        drop(orphans(before, after));
        update(id, () => after);
        if (made.found) setFound((f) => ({ ...f, [picture]: made.found! }));
        return true;
      } catch (err) {
        drop(stored);
        setErrors((e) => ({ ...e, [id]: (err as Error).message }));
        return false;
      }
    },
    [get, update]
  );

  /** Make a change, after any already on their way. `retry` is a version to have another go at. */
  const remodel = useCallback(
    (id: string, change: Change, retry?: string): Promise<boolean> => {
      const count = (by: number) => setBusy((b) => ({ ...b, [id]: (b[id] ?? 0) + by }));
      count(1);
      const job = (queue.current.get(id) ?? Promise.resolve()).then(() => draw(id, change, retry));
      queue.current.set(id, job);
      return job.finally(() => count(-1));
    },
    [draw]
  );

  /** Take back the version on screen. */
  const undo = useCallback(
    (id: string) => {
      const before = get(id);
      if (!before) return;
      const after = removeVersion(before, before.shown);
      drop(orphans(before, after));
      update(id, () => after);
    },
    [get, update]
  );

  const remove = useCallback(
    (id: string) => {
      const project = get(id);
      if (!project) return;
      drop(orphans(project));
      apply((list) => list.filter((p) => p.id !== id));
    },
    [apply, get]
  );

  const openExample = useCallback(() => {
    if (!get(EXAMPLE_ID)) apply((list) => [...list, exampleProject()]);
    return EXAMPLE_ID;
  }, [apply, get]);

  return { projects, busy, looking, errors, found, create, remodel, undo, remove, update, openExample };
}
