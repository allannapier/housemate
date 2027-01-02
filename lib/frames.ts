/** Picking room stills from a tour: the sharpest few frames of each room, taken apart in time. */
import { autoName, isAutoName } from "./shoot";

export interface Frame {
  /** A JPEG data URL. */
  url: string;
  /** How sharp it is. */
  score: number;
  /** When it was taken, in milliseconds. */
  at: number;
  /** Taken with the shutter button, so it is kept whatever it scores. */
  pinned?: boolean;
}

/** Newest pinned frames first, then the sharpest. The first is the one offered. */
export interface FilmedRoom {
  /** Empty until a room has been named. */
  name: string;
  frames: Frame[];
}

export const MAX_FRAMES = 4;
/** Frames closer together than this show the same view. */
const SAME_VIEW = 3000;

const best = (a: Frame, b: Frame) =>
  Number(!!b.pinned) - Number(!!a.pinned) || (a.pinned ? b.at - a.at : b.score - a.score);

function put(rooms: FilmedRoom[], name: string, frames: Frame[]): FilmedRoom[] {
  const room = { name, frames: [...frames].sort(best).slice(0, MAX_FRAMES) };
  return rooms.some((r) => r.name === name) ? rooms.map((r) => (r.name === name ? room : r)) : [...rooms, room];
}

const framesOf = (rooms: FilmedRoom[], name: string) => rooms.find((r) => r.name === name)?.frames ?? [];

const near = (frames: Frame[], at: number) => frames.find((f) => !f.pinned && Math.abs(at - f.at) < SAME_VIEW);

/** Whether a frame is worth encoding. */
export function wouldKeep(rooms: FilmedRoom[], name: string, score: number, at: number): boolean {
  const frames = framesOf(rooms, name);
  const same = near(frames, at);
  if (same) return score > same.score;
  return frames.length < MAX_FRAMES || frames.some((f) => !f.pinned && score > f.score);
}

/** Offer a frame from the running camera. */
export function offer(rooms: FilmedRoom[], name: string, frame: Frame): FilmedRoom[] {
  if (!wouldKeep(rooms, name, frame.score, frame.at)) return rooms;
  const frames = framesOf(rooms, name);
  const same = near(frames, frame.at);
  return put(rooms, name, [...frames.filter((f) => f !== same), frame]);
}

/** The shutter button: keep this view. With no room named yet, it starts a new one. */
export function pin(rooms: FilmedRoom[], name: string, frame: Frame): { rooms: FilmedRoom[]; name: string } {
  const to = name || autoName(rooms.map((r) => r.name));
  return { rooms: put(rooms, to, [...framesOf(rooms, to), { ...frame, pinned: true }]), name: to };
}

/** A room has been named. What was filmed before any name is taken to be the first room named. */
export function nameRoom(rooms: FilmedRoom[], name: string): FilmedRoom[] {
  const before = rooms.find((r) => !r.name);
  if (!before) return rooms;
  const rest = rooms.filter((r) => r.name);
  const first = rest.every((r) => r.name === name || isAutoName(r.name));
  return first ? put(rest, name, [...framesOf(rest, name), ...before.frames]) : rest;
}

/** The rooms to offer at the end of a tour. */
export function filmedRooms(rooms: FilmedRoom[]): FilmedRoom[] {
  const named = rooms.filter((r) => r.name);
  return named.length ? named : rooms.map((r) => ({ ...r, name: "Room 1" }));
}
