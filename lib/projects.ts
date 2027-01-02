/**
 * A project: one photo (a room, the front of a house, a car) and the versions tried on it.
 * It stays on the device; the pictures are in IndexedDB (lib/photos.ts).
 */
import { uid } from "./types";

/** The shapes Gemini can be asked for. */
export const ASPECT_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"] as const;
/** Pictures of exact things that can go with one change. */
export const MAX_ITEMS = 3;
/** How long a change can be. */
export const MAX_REQUEST = 300;

export function closestRatio(width: number, height: number) {
  const off = (ratio: string) => {
    const [w, h] = ratio.split(":").map(Number);
    return Math.abs(Math.log((width * h) / (height * w)));
  };
  return [...ASPECT_RATIOS].sort((a, b) => off(a) - off(b))[0];
}

export interface Picture {
  /** The photo's id in IndexedDB. */
  id: string;
  /** Bundled artwork for the example, used instead. */
  url?: string;
}

/** Something found in the shops, or read from a link the owner pasted. */
export interface Product {
  id: string;
  title: string;
  image: string;
  /** As it was when found. A pasted link's shop may not give one. */
  price?: number;
  currency?: string;
  /** The shop's address, such as "dfs.co.uk". */
  shop: string;
  /** The buy link, which may pay a commission. */
  url: string;
}

/** One thing a change put into the picture. */
export interface Item {
  name: string;
  product?: Product;
  /** The picture of it that was sent with the change. Without one, it came from their words. */
  picture?: Picture;
}

export interface Version extends Picture {
  /** The version this one was made from, or "" for the original photo. */
  from: string;
  /** A few words, e.g. "Sage walls". */
  name: string;
  /** What was asked for. */
  request: string;
  items: Item[];
  /** Names of earlier items this change took away. */
  gone?: string[];
}

export interface Project {
  id: string;
  /** Empty until Gemini or the owner has named it. */
  name: string;
  /** What the photo looks like, e.g. "a car". */
  what?: string;
  /** Changes to suggest before the first one. */
  ideas?: string[];
  photo: Picture;
  /** In the order they were made. */
  versions: Version[];
  /** The version on screen, or "" for the original. */
  shown: string;
}

export const newProject = (photo: Picture, name = ""): Project => ({
  id: uid(),
  name,
  photo,
  versions: [],
  shown: "",
});

export const titleOf = (project: Project) => project.name || "New project";

export const versionOf = (project: Project, id: string) => project.versions.find((v) => v.id === id);
export const shownVersion = (project: Project) => versionOf(project, project.shown);
/** The picture on screen, which the next change is made to. */
export const shownPicture = (project: Project): Picture => shownVersion(project) ?? project.photo;

export const countLabel = (project: Project) => {
  const n = project.versions.length;
  return n === 0 ? "No changes yet" : n === 1 ? "1 version" : `${n} versions`;
};

export const addVersion = (project: Project, version: Version): Project => ({
  ...project,
  versions: [...project.versions, version],
  shown: version.id,
});

const hasChildren = (project: Project, id: string) => project.versions.some((v) => v.from === id);

/**
 * Put another go at a change in the old one's place. If later versions were made from the old
 * one it stays, and the new go is added alongside.
 */
export function retried(project: Project, old: string, version: Version): Project {
  if (!versionOf(project, old) || hasChildren(project, old)) return addVersion(project, version);
  return { ...project, versions: project.versions.map((v) => (v.id === old ? version : v)), shown: version.id };
}

/** Take a version away. Any made from it still hold its change, so they take over its items. */
export function removeVersion(project: Project, id: string): Project {
  const removed = versionOf(project, id);
  if (!removed) return project;
  const versions = project.versions
    .filter((v) => v.id !== id)
    .map((v) =>
      v.from === id
        ? { ...v, from: removed.from, items: [...removed.items, ...v.items], gone: [...(removed.gone ?? []), ...(v.gone ?? [])] }
        : v
    );
  return { ...project, versions, shown: project.shown === id ? removed.from : project.shown };
}

/** Everything changed to get from the original to a version, oldest first, with where each came in. */
export function itemsIn(project: Project, id: string): (Item & { version: Version })[] {
  const chain: Version[] = [];
  for (let v = versionOf(project, id); v && !chain.includes(v); v = versionOf(project, v.from)) chain.unshift(v);
  return chain.reduce<(Item & { version: Version })[]>((items, version) => {
    const gone = new Set((version.gone ?? []).map((name) => name.toLowerCase()));
    return [...items.filter((i) => !gone.has(i.name.toLowerCase())), ...version.items.map((i) => ({ ...i, version }))];
  }, []);
}

/** Every stored picture a project holds, for deleting with it. */
export const photoIds = (project: Project): string[] => [
  ...new Set(
    [
      project.photo,
      ...project.versions,
      ...project.versions.flatMap((v) => v.items.flatMap((i) => (i.picture ? [i.picture] : []))),
    ].flatMap((p) => (p.url ? [] : [p.id]))
  ),
];

/** Pictures held before a change to a project that nothing holds after it. */
export function orphans(before: Project, after?: Project): string[] {
  const kept = new Set(after ? photoIds(after) : []);
  return photoIds(before).filter((id) => !kept.has(id));
}

/** A few words from a request, for when Gemini hasn't named the change. */
export function shortName(request: string): string {
  const words = request.trim().split(/\s+/).slice(0, 4).join(" ").slice(0, 28).replace(/[.,;:]+$/, "");
  return words ? words[0].toUpperCase() + words.slice(1) : "Change";
}

/** What the app kept before projects: rooms, each with stills, cleaned copies and designs. */
interface OldShoot {
  example?: boolean;
  rooms?: {
    id: string;
    name: string;
    chosen: string;
    mode: string;
    style: string;
    designShot?: string;
    shots: (Picture & {
      cleaned?: Record<string, Picture>;
      designs?: (Picture & { request: string; product?: Product })[];
    })[];
  }[];
}

/** Rooms already on the device become projects: the photo as the room showed it, then its designs. */
export function fromShoot(shoot: OldShoot | null): Project[] {
  if (!shoot || shoot.example || !Array.isArray(shoot.rooms)) return [];
  return shoot.rooms.flatMap((room): Project[] => {
    const chosen = room.shots?.find((s) => s.id === room.chosen) ?? room.shots?.[0];
    const shot = chosen?.designs?.length
      ? chosen
      : (room.shots?.find((s) => s.id === room.designShot && s.designs?.length) ?? chosen);
    if (!shot) return [];
    const cleaned = shot.cleaned?.[room.mode === "staged" ? `staged:${room.style}` : "tidy"];
    const { id, url } = cleaned ?? shot;
    const versions = (shot.designs ?? []).map((d, i, all): Version => ({
      id: d.id,
      url: d.url,
      from: all[i - 1]?.id ?? "",
      name: shortName(d.product?.title ?? d.request),
      request: d.request,
      items: [d.product ? { name: d.product.title, product: d.product } : { name: shortName(d.request) }],
    }));
    return [{ id: room.id, name: room.name, photo: { id, url }, versions, shown: versions.at(-1)?.id ?? "" }];
  });
}
