import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NextRequest } from "next/server";
import { POST as analyse } from "@/app/api/analyse/route";
import { POST as ask } from "@/app/api/ask/route";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.GEMINI_API_KEY;
});

const request = (url: string, body: unknown) =>
  new NextRequest(`http://test${url}`, { method: "POST", body: JSON.stringify(body) });

/** Stand in for Gemini, replying with each response in turn, and record what was sent. */
function gemini(...replies: (object | number)[]) {
  process.env.GEMINI_API_KEY = "test-key";
  const sent: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string));
    const reply = replies.shift()!;
    if (typeof reply === "number") return new Response("nope", { status: reply });
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] });
  }) as typeof fetch;
  return sent;
}

const image = { imageBase64: "abc", mimeType: "image/jpeg" };

test("analyse asks for structured output", async () => {
  const sent = gemini({ kind: "appliance", name: "Boiler" });
  const res = await analyse(request("/api/analyse", image));
  const body = await res.json();
  assert.equal(body.demo, false);
  assert.equal(body.name, "Boiler");
  assert.ok(sent[0].generationConfig.responseJsonSchema.properties.readings);
  assert.equal(sent[0].generationConfig.temperature, 0.2);
});

test("a rejected schema falls back to asking in the prompt", async () => {
  const sent = gemini(400, { kind: "place", name: "Drawer" });
  const res = await analyse(request("/api/analyse", image));
  assert.equal((await res.json()).name, "Drawer");
  assert.equal(sent[1].generationConfig.responseJsonSchema, undefined);
  assert.match(sent[1].contents[0].parts.at(-1).text, /JSON Schema/);
});

test("the closeup mode only reads the label", async () => {
  const sent = gemini({ model: "Series 4", confidence: "high", name: "ignored" });
  const res = await analyse(request("/api/analyse", { ...image, mode: "closeup", subject: "Washer" }));
  const body = await res.json();
  assert.equal(body.model, "Series 4");
  assert.equal(body.name, undefined);
  assert.match(sent[0].contents[0].parts[0].text, /closer crop of a photo of a "Washer"/);
});

test("a quota error is explained", async () => {
  gemini(429);
  const res = await analyse(request("/api/analyse", image));
  assert.equal(res.status, 429);
  assert.match((await res.json()).error, /busy/);
});

test("ask sends item details, dates and issues but no picture data", async () => {
  const sent = gemini({ title: "In the study", answer: "Blue folder.", urgency: "none", steps: [], sources: ["d"] });
  const record = {
    id: "d",
    kind: "place",
    name: "Drawer",
    room: "Study",
    location: "Study",
    photoId: "secret-photo-id",
    photographed: "2027-01-01",
    issues: [{ title: "Damp", urgency: "monitor" }],
    items: [{ id: "i", name: "Passports", detail: "blue folder, top", box: { x: 0, y: 0, w: 1, h: 1 } }],
  };
  const res = await ask(request("/api/ask", { question: "Where are the passports?", records: [record], reminders: [] }));
  assert.deepEqual((await res.json()).sources, ["d"]);
  const prompt = sent[0].contents[0].parts[0].text;
  assert.match(prompt, /blue folder, top/);
  assert.match(prompt, /2027-01-01/);
  assert.match(prompt, /Damp/);
  assert.doesNotMatch(prompt, /secret-photo-id|"box"/);
});

test("without a key both routes return labelled samples", async () => {
  assert.equal((await (await analyse(request("/api/analyse", image))).json()).demo, true);
  const res = await ask(request("/api/ask", { question: "leak", records: [] }));
  assert.equal((await res.json()).demo, true);
});
