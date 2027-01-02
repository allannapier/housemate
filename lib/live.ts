/**
 * Talk it through: what is said to Gemini's Live API over its WebSocket, and what comes back.
 * Used by the token route (the session setup), the browser and eval/live.mjs.
 */
import { MAX_REQUEST } from "./projects";
import { redact } from "./redact";

export const INPUT_RATE = 16_000;
export const OUTPUT_RATE = 24_000;

export const livePrompt = `You are Showhome. Someone is pointing their phone camera at something they are thinking of changing, such as a room, the front of their house, their garden or their car, and telling you what they would like. You see through the camera and hear them.

When they ask for a change (for example "make the door navy and render the walls white", or "what would a roof box look like?"), call remodel_photo first, before saying anything, with the whole change in "request". Then say in one short sentence that you're drawing it, not that it is done: you aren't told when it is ready, but their screen shows it. Call it again each time they ask for something else.

"subject" is a short name for what they are showing, such as "Living room", "Front of house" or "My car". "same" is true when the change is another one to the thing they last changed, and false when they have moved on to something else or this is the first.

It is a design idea, not how things are. Never use it to hide damage such as damp, cracks, rust or dents: say you show changes but don't hide damage.

Speak British English, in one or two short sentences. Do not describe what you see unless asked. Never identify or describe a person.`;

/**
 * The whole session. It is locked into the token on the server, and Google then ignores
 * whatever setup the browser sends. Thinking is left unset: BLOCKING only works without it.
 */
export function sessionSetup(model: string) {
  return {
    model: `models/${model}`,
    generationConfig: { responseModalities: ["AUDIO"] },
    systemInstruction: { parts: [{ text: livePrompt }] },
    // What they said is shown on screen.
    inputAudioTranscription: {},
    // Without compression a session with video stops after 2 minutes.
    contextWindowCompression: { slidingWindow: {} },
    tools: [
      {
        functionDeclarations: [
          {
            name: "remodel_photo",
            description: "Take a still photo of what the camera sees now and show a change to it.",
            behavior: "BLOCKING",
            parameters: {
              type: "OBJECT",
              properties: {
                request: { type: "STRING", description: "The whole change, e.g. Paint the front door navy" },
                subject: { type: "STRING", description: "What is being changed, e.g. Front of house" },
                same: { type: "BOOLEAN", description: "True if it changes the same thing as the last change" },
              },
              required: ["request"],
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

export interface Call {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LiveMessage {
  ready: boolean;
  /** Base64 PCM at OUTPUT_RATE. */
  audio: string[];
  /** What the person has just said, a piece at a time. */
  heard: string;
  interrupted: boolean;
  turnComplete: boolean;
  calls: Call[];
  goAway: boolean;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function readMessage(raw: string): LiveMessage {
  const m: any = JSON.parse(raw);
  const content = m.serverContent ?? {};
  return {
    ready: !!m.setupComplete,
    audio: (content.modelTurn?.parts ?? []).flatMap((p: any) => (p.inlineData?.data ? [p.inlineData.data] : [])),
    heard: content.inputTranscription?.text ?? "",
    interrupted: !!content.interrupted,
    turnComplete: !!content.turnComplete,
    calls: (m.toolCall?.functionCalls ?? []).map((c: any) => ({ id: c.id, name: c.name, args: c.args ?? {} })),
    goAway: !!m.goAway,
  };
}

/** A change asked for by voice. */
export interface Ask {
  request: string;
  /** Empty if Gemini didn't say. */
  subject: string;
  /** Another change to the thing last changed. */
  same: boolean;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Apply Gemini's calls. The reply has one result for every call: Gemini waits for it before it
 * speaks. Changes asked for at once are made as one. Drawing is not waited for.
 */
export function runCalls(calls: Call[], camera: boolean): { reply: string; ask?: Ask } {
  let ask: Ask | undefined;
  const functionResponses = calls.map(({ id, name, args }) => {
    let response: object = { error: "There is no such function." };
    if (name === "remodel_photo") {
      const request = redact(str(args.request, MAX_REQUEST));
      if (!request) response = { error: "Say what to change." };
      else if (!camera) response = { error: "The camera isn’t ready. Ask them to try again." };
      else {
        ask = ask
          ? { ...ask, request: `${ask.request}; ${request}`.slice(0, MAX_REQUEST) }
          : { request, subject: redact(str(args.subject, 40)), same: args.same === true };
        response = { result: "now being drawn. It is not ready yet." };
      }
    }
    return { id, name, response };
  });
  return { reply: JSON.stringify({ toolResponse: { functionResponses } }), ask };
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export const fromBase64 = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
