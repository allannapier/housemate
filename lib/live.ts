/**
 * The live tour: what is said to Gemini's Live API over its WebSocket, and what comes back.
 * Used by the token route (the session setup), the browser and eval/live.mjs.
 */
import { roomFrom } from "./home";
import { tourPrompt } from "./prompts";
import { redactItem } from "./redact";

export const INPUT_RATE = 16_000;
export const OUTPUT_RATE = 24_000;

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
          {
            name: "save_item",
            description: "Save one thing the owner has pointed out in their home.",
            behavior: "BLOCKING",
            parameters: {
              type: "OBJECT",
              properties: {
                name: { type: "STRING", description: "Short title, e.g. Boiler" },
                room: { type: "STRING", description: "The room, if said or obvious" },
                note: { type: "STRING", description: "Where it is, or one thing worth remembering" },
              },
              required: ["name"],
            },
          },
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
  room: string;
  note: string;
}

export interface Call {
  id: string;
  name: string;
  /** What to save, cleaned; missing for a function we don't have. */
  thing?: Thing;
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

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function thingFrom(args: { name?: unknown; room?: unknown; note?: unknown } = {}): Thing {
  return {
    name: redactItem(str(args.name, 80)) || "New item",
    room: roomFrom(str(args.room, 60)),
    note: redactItem(str(args.note, 200)),
  };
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
    calls: (m.toolCall?.functionCalls ?? []).map((c: any) => ({
      id: c.id,
      name: c.name,
      thing: c.name === "save_item" ? thingFrom(c.args) : undefined,
    })),
    cancelled: m.toolCallCancellation?.ids ?? [],
    goAway: !!m.goAway,
  };
}

/** One result for every call: Gemini waits for it before it speaks. */
export const toolReply = (calls: Call[]) =>
  JSON.stringify({
    toolResponse: {
      functionResponses: calls.map(({ id, name, thing }) => ({
        id,
        name,
        response: thing ? { result: "saved", name: thing.name } : { error: "There is no such function." },
      })),
    },
  });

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
