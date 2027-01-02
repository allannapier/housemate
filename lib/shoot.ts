/**
 * A shoot: the rooms being shown, the stills taken of each and their cleaned versions.
 * It stays on the device; the pictures are in IndexedDB (lib/photos.ts).
 */
import { uid } from "./types";

export type Mode = "tidy" | "staged";
export type Style = "bright" | "cosy" | "scandi";
export const STYLES: { id: Style; label: string }[] = [
  { id: "bright", label: "Bright & minimal" },
  { id: "cosy", label: "Cosy" },
  { id: "scandi", label: "Scandinavian" },
];
/** One cleaned result is kept for each of these, so only Regenerate costs again. */
export type Variant = "tidy" | `staged:${Style}`;

/** The shapes Gemini can be asked for. */
export const ASPECT_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"] as const;
/** Photos of the exact thing to add. */
export const MAX_ITEMS = 3;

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

/** A change the owner is picturing. It is not how the home is, so it stays out of the packs. */
export interface Design extends Picture {
  /** What was asked for. */
  request: string;
  /** The shop product drawn in by this change. */
  product?: Product;
}

export interface Shot extends Picture {
  cleaned: Partial<Record<Variant, Picture>>;
  /** Changes tried on this photo, each made to the one before. The last is the one shown. */
  designs?: Design[];
  /** What the owner asked to have cleared from it, said on the tour. */
  ask?: string;
}

export interface Room {
  id: string;
  name: string;
  /** In the order the rooms' stills are offered. */
  shots: Shot[];
  /** The still in use. */
  chosen: string;
  mode: Mode;
  style: Style;
  /** A designed still other than the chosen one, which the room's design still opens. */
  designShot?: string;
}

export interface Shoot {
  example: boolean;
  rooms: Room[];
}

export const emptyShoot = (): Shoot => ({ example: false, rooms: [] });

export const newShot = (id = uid()): Shot => ({ id, cleaned: {} });

export const newRoom = (name: string, shots: Shot[], chosen = shots[0].id): Room => ({
  id: uid(),
  name,
  shots,
  chosen,
  mode: "tidy",
  style: "bright",
});

export const chosenShot = (room: Room): Shot => room.shots.find((s) => s.id === room.chosen) ?? room.shots[0];
export const variantOf = (room: Pick<Room, "mode" | "style">): Variant =>
  room.mode === "tidy" ? "tidy" : `staged:${room.style}`;
export const cleanedOf = (room: Room): Picture | undefined => chosenShot(room).cleaned[variantOf(room)];

const AUTO_NAME = /^Room \d+$/;
export const isAutoName = (name: string) => AUTO_NAME.test(name);

/** The next unused "Room 3". */
export function autoName(taken: string[]): string {
  let n = 1;
  while (taken.includes(`Room ${n}`)) n++;
  return `Room ${n}`;
}

/** The names people tend to want, offered when renaming. */
export const ROOM_NAMES = ["Kitchen", "Living room", "Bedroom", "Bathroom", "Dining room", "Hall", "Study", "Garden", "Outside"];

/**
 * Add what was filmed or uploaded. Filming a room that is already there retakes it: the new
 * stills join it and the first of them is used. The example makes way for real rooms.
 */
export function addRooms(shoot: Shoot, added: Room[]): Shoot {
  if (!added.length) return shoot;
  const rooms = shoot.example ? [] : [...shoot.rooms];
  for (const room of added) {
    const at = rooms.findIndex((r) => !isAutoName(r.name) && r.name.toLowerCase() === room.name.toLowerCase());
    if (at >= 0) {
      // A still that arrives already cleaned brings the setting it was cleaned with.
      const { mode, style } = cleanedOf(room) ? room : rooms[at];
      const designShot = room.designShot ?? rooms[at].designShot;
      rooms[at] = { ...rooms[at], mode, style, designShot, shots: [...room.shots, ...rooms[at].shots], chosen: room.chosen };
    } else {
      const name = isAutoName(room.name) ? autoName(rooms.map((r) => r.name)) : room.name;
      rooms.push({ ...room, name });
    }
  }
  return { example: false, rooms };
}

export const changeRoom = (shoot: Shoot, id: string, change: (room: Room) => Room): Shoot => ({
  ...shoot,
  rooms: shoot.rooms.map((r) => (r.id === id ? change(r) : r)),
});

export function moveRoom(shoot: Shoot, id: string, by: -1 | 1): Shoot {
  const from = shoot.rooms.findIndex((r) => r.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= shoot.rooms.length) return shoot;
  const rooms = [...shoot.rooms];
  [rooms[from], rooms[to]] = [rooms[to], rooms[from]];
  return { ...shoot, rooms };
}

const changeShot = (shoot: Shoot, shotId: string, change: (shot: Shot) => Shot): Shoot => ({
  ...shoot,
  rooms: shoot.rooms.map((room) => ({ ...room, shots: room.shots.map((s) => (s.id === shotId ? change(s) : s)) })),
});

/** Put a cleaned picture on the still it was made from, wherever that still is now. */
export const setCleaned = (shoot: Shoot, shotId: string, variant: Variant, picture: Picture): Shoot =>
  changeShot(shoot, shotId, (s) => ({ ...s, cleaned: { ...s.cleaned, [variant]: picture } }));

export const addDesign = (shoot: Shoot, shotId: string, design: Design): Shoot =>
  changeShot(shoot, shotId, (s) => ({ ...s, designs: [...(s.designs ?? []), design] }));

/** Take back the last change. */
export const undoDesign = (shoot: Shoot, shotId: string): Shoot =>
  changeShot(shoot, shotId, (s) => ({ ...s, designs: s.designs?.slice(0, -1) }));

export const withoutLastDesign = (room: Room): Room => {
  const shot = chosenShot(room);
  return { ...room, shots: room.shots.map((s) => (s === shot ? { ...s, designs: s.designs?.slice(0, -1) } : s)) };
};

/** The room as its design screen sees it: on the still the design was made from. */
export const designRoom = (room: Room): Room =>
  !chosenShot(room).designs?.length && room.shots.some((s) => s.id === room.designShot && s.designs?.length)
    ? { ...room, chosen: room.designShot! }
    : room;

/** What a new change is made to: the last design, else the photo as the card shows it. */
export const designBase = (room: Room): Picture => chosenShot(room).designs?.at(-1) ?? cleanedOf(room) ?? chosenShot(room);

/** Every stored photo a room holds, for deleting with it. */
export const photoIds = (room: Room): string[] =>
  room.shots.flatMap((s) => [s, ...Object.values(s.cleaned), ...(s.designs ?? [])]).flatMap((p) => (p.url ? [] : [p.id]));

const art = (name: string) => `/example/${name}.svg`;

/** A made-up messy home, shown before and after. Its pictures are drawings, and say so. */
export function exampleShoot(): Shoot {
  const room = (name: string, file: string): Room => {
    const shot: Shot = {
      id: `ex-${file}`,
      url: art(`${file}-before`),
      cleaned: { tidy: { id: `ex-${file}-tidy`, url: art(`${file}-after`) } },
    };
    return { ...newRoom(name, [shot]), id: `ex-room-${file}` };
  };
  return { example: true, rooms: [room("Kitchen", "kitchen"), room("Bedroom", "bedroom")] };
}
