/**
 * The live tour: what is said to Gemini's Live API over its WebSocket, and what comes back.
 * Used by the token route (the session setup), the browser and eval/live.mjs.
 */
import { capitalise, roomFrom } from "./home";
import { tourPrompt } from "./prompts";
import { redactItem } from "./redact";
import { STYLES, type Mode, type Style } from "./shoot";
import type { RecordKind } from "./types";

export const INPUT_RATE = 16_000;
export const OUTPUT_RATE = 24_000;

const KINDS: RecordKind[] = ["place", "appliance", "utility"];

/** What save_item and update_item can both say about a thing. */
const FIELDS = {
  name: { type: "STRING", description: "Short title, e.g. Boiler" },
  kind: {
    type: "STRING",
    enum: KINDS,
    description:
      "utility: a stopcock, fuse box, meter or shut-off valve. appliance: a boiler, machine or other product. place: anything else, such as a drawer or cupboard",
  },
  room: { type: "STRING", description: "The room, e.g. Garage, if said or obvious" },
  location: { type: "STRING", description: "Where exactly, e.g. Under the sink" },
  note: { type: "STRING", description: "One other thing worth remembering" },
};

const ROOM_FIELD = { room: { type: "STRING", description: "The room, e.g. Kitchen" } };

const declare = (name: string, description: string, properties: object, required: string[]) => ({
  name,
  description,
  behavior: "BLOCKING",
  parameters: { type: "OBJECT", properties, required },
});

/**
 * The whole session. It is locked into the token on the server, and Google then ignores
 * whatever setup the browser sends. Thinking is left unset: BLOCKING only works without it.
 */
export function sessionSetup(model: string) {
  return {
    model: `models/${model}`,
    generationConfig: { responseModalities: ["AUDIO"] },
    systemInstruction: { parts: [{ text: tourPrompt() }] },
    outputAudioTranscription: {},
    // Without compression a session with video stops after 2 minutes.
    contextWindowCompression: { slidingWindow: {} },
    tools: [
      {
        functionDeclarations: [
          declare("start_room", "The owner is now filming a different room.", ROOM_FIELD, ["room"]),
          declare("save_item", "Save one thing the owner has pointed out in their home.", FIELDS, ["name", "kind"]),
          declare(
            "update_item",
            "Correct something already saved on this tour.",
            { number: { type: "INTEGER", description: "The number save_item returned for it" }, ...FIELDS },
            ["number"]
          ),
          declare(
            "clean_photo",
            "Take a still photo of what the camera sees now and clean it. Use whenever the owner asks to clean, tidy, clear, remove or stage something.",
            {
              request: { type: "STRING", description: "What the owner asked for, e.g. Remove the clutter from the table" },
              mode: {
                type: "STRING",
                enum: ["tidy", "staged"],
                description: "staged only if they ask for the room to be styled or staged, otherwise tidy",
              },
              style: { type: "STRING", enum: STYLES.map((s) => s.id), description: "For staged: the look they ask for" },
              ...ROOM_FIELD,
            },
            ["request"]
          ),
          declare(
            "remodel_photo",
            "Take a still photo of what the camera sees now and show a change the owner is picturing. Use when they ask to add, replace, move or take out furniture, or to build, extend or repaint something.",
            {
              request: {
                type: "STRING",
                description: "The whole change, e.g. Add a dark green velvet sofa against the far wall",
              },
              ...ROOM_FIELD,
            },
            ["request"]
          ),
        ],
      },
    ],
  };
}

/** The address that takes a single-use token in place of the API key. */
export const socketUrl = (token: string) =>
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained" +
  `?access_token=${encodeURIComponent(token)}`;

export const setupMessage = (model: string) => JSON.stringify({ setup: { model: `models/${model}` } });

export const audioMessage = (data: string) =>
  JSON.stringify({ realtimeInput: { audio: { data, mimeType: `audio/pcm;rate=${INPUT_RATE}` } } });

export const videoMessage = (data: string) =>
  JSON.stringify({ realtimeInput: { video: { data, mimeType: "image/jpeg" } } });

export interface Thing {
  name: string;
  kind: RecordKind;
  room: string;
  location: string;
  note: string;
}

/** A thing saved on this tour, waiting to be checked. */
export interface Capture extends Thing {
  /** How Gemini refers to it. Never reused, even after a cancel. */
  number: number;
  /** A JPEG data URL. */
  still?: string;
}

export interface Call {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LiveMessage {
  ready: boolean;
  /** Base64 PCM at OUTPUT_RATE. */
  audio: string[];
  caption: string;
  interrupted: boolean;
  turnComplete: boolean;
  calls: Call[];
  /** Ids of calls Gemini has withdrawn. */
  cancelled: string[];
  goAway: boolean;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function readMessage(raw: string): LiveMessage {
  const m: any = JSON.parse(raw);
  const content = m.serverContent ?? {};
  return {
    ready: !!m.setupComplete,
    audio: (content.modelTurn?.parts ?? []).flatMap((p: any) => (p.inlineData?.data ? [p.inlineData.data] : [])),
    caption: content.outputTranscription?.text ?? "",
    interrupted: !!content.interrupted,
    turnComplete: !!content.turnComplete,
    calls: (m.toolCall?.functionCalls ?? []).map((c: any) => ({ id: c.id, name: c.name, args: c.args ?? {} })),
    cancelled: m.toolCallCancellation?.ids ?? [],
    goAway: !!m.goAway,
  };
}

/** A photo to be cleaned or remodelled, as asked for on the tour. */
export interface CleanJob {
  /** The photo taken of the view, a JPEG data URL. */
  still: string;
  /** Empty if no room has been named. */
  room: string;
  request: string;
  /** "design" is a change to the home, not a clean of it. */
  mode: Mode | "design";
  style: Style;
}

/** What has been saved so far, and how to take back each call. */
export interface Log {
  things: Capture[];
  /** The last number handed out. */
  last: number;
  /** The room being filmed, if one has been said. */
  room: string;
  /** By call id: the values a call replaced, or no values for a save. */
  undo: Record<string, Undo>;
}

type Undo = { number: number; before?: Partial<Thing> } | { room: string };

export const newLog = (): Log => ({ things: [], last: 0, room: "", undo: {} });

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** A room as said, without "the" or "my". */
function saidRoom(said: string): string {
  return capitalise(redactItem(said).replace(/^(in )?(the|my|our) /i, ""));
}

/** A room we know by its usual name, or else as said, e.g. "Conservatory". */
function roomName(said: string): string {
  return roomFrom(redactItem(said)) || saidRoom(said);
}

/** The fields a call gave, cleaned. Missing ones, and any left empty by cleaning, are left out. */
function fieldsFrom(args: Record<string, unknown>): Partial<Thing> {
  const fields: Partial<Thing> = {
    name: redactItem(str(args.name, 80)),
    kind: KINDS.find((k) => k === args.kind),
    room: roomName(str(args.room, 60)),
    location: redactItem(str(args.location, 120)),
    note: redactItem(str(args.note, 200)),
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value));
}

/**
 * Apply Gemini's calls. The reply has one result for every call: Gemini waits for it
 * before it speaks. `still` is kept with anything saved; a correction keeps the first one.
 * `view` is a full-size photo of the camera now, for cleaning. The cleaning is not waited for.
 */
export function runCalls(
  log: Log,
  calls: Call[],
  still?: string,
  view?: string
): { log: Log; reply: string; clean?: CleanJob } {
  let { things, last, room } = log;
  const undo = { ...log.undo };
  let clean: CleanJob | undefined;

  const functionResponses = calls.map(({ id, name, args }) => {
    let response: object = { error: "There is no such function." };
    if (name === "start_room") {
      // Not the usual name: a second bedroom is a room of its own.
      const said = saidRoom(str(args.room, 60));
      if (said) {
        undo[id] = { room };
        room = said;
        response = { result: "filming", room };
      } else {
        response = { error: "Say which room it is." };
      }
    } else if (name === "clean_photo" || name === "remodel_photo") {
      const design = name === "remodel_photo";
      const request = redactItem(str(args.request, design ? 300 : 200));
      if (design && !request) {
        response = { error: "Say what to change." };
      } else if (view) {
        // A room said here counts only when none has been: start_room is what moves rooms.
        const said = room ? "" : saidRoom(str(args.room, 60));
        if (said) {
          undo[id] = { room };
          room = said;
        }
        // One photo of one view, however many times it is asked for at once.
        // Asked to do both at once, the change is the one that can't be made later with a tap.
        if (!clean || (design && clean.mode !== "design")) {
          clean = {
            still: view,
            room,
            request,
            mode: design ? "design" : args.mode === "staged" ? "staged" : "tidy",
            style: STYLES.find((s) => s.id === args.style)?.id ?? "bright",
          };
        }
        const doing = design ? "drawn" : "cleaned";
        response = { result: `photo taken, now being ${doing}. It is not ready yet.`, room: room || undefined };
      } else {
        response = { error: "The camera isn’t ready. Ask them to try again." };
      }
    } else if (name === "save_item") {
      const thing: Capture = {
        name: "New item",
        kind: "place",
        room: "",
        location: "",
        note: "",
        ...fieldsFrom(args),
        number: ++last,
        still,
      };
      things = [...things, thing];
      undo[id] = { number: thing.number };
      room ||= thing.room;
      response = { result: "saved", number: thing.number, name: thing.name };
    } else if (name === "update_item") {
      const old = things.find((t) => t.number === Number(args.number));
      if (old) {
        const changes = fieldsFrom(args);
        const thing = { ...old, ...changes };
        things = things.map((t) => (t === old ? thing : t));
        undo[id] = {
          number: old.number,
          before: Object.fromEntries(Object.keys(changes).map((key) => [key, old[key as keyof Thing]])),
        };
        response = { result: "updated", number: thing.number, name: thing.name, room: thing.room, location: thing.location };
      } else {
        // With the list, Gemini can try again with the right number.
        response = {
          error: "There is no saved thing with that number.",
          saved: things.map(({ number, name, room }) => ({ number, name, room })),
        };
      }
    }
    return { id, name, response };
  });

  const reply = JSON.stringify({ toolResponse: { functionResponses } });
  return { log: { things, last, room, undo }, reply, clean };
}

/** Gemini has withdrawn these calls: drop what they saved and put back what they changed. */
export function cancelCalls(log: Log, ids: string[]): Log {
  let { things, room } = log;
  // Newest first, so that the oldest values are the ones left.
  for (const id of [...ids].reverse()) {
    const done = log.undo[id];
    if (!done) continue;
    if ("room" in done) {
      room = done.room;
      continue;
    }
    things = done.before
      ? things.map((t) => (t.number === done.number ? { ...t, ...done.before } : t))
      : things.filter((t) => t.number !== done.number);
  }
  return { ...log, things, room };
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export const fromBase64 = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

/** How much neighbouring pixels differ, from RGBA data: a blurred frame scores low. */
export function sharpness(rgba: Uint8ClampedArray, width: number): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i + 4 < rgba.length; i += 4) {
    if ((i / 4 + 1) % width === 0) continue; // the next pixel is on the next row
    const step = rgba[i + 5] - rgba[i + 1]; // green stands in for brightness
    sum += step * step;
    count++;
  }
  return count ? sum / count : 0;
}
