import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NextRequest } from "next/server";
import { POST as analyse } from "@/app/api/analyse/route";
import { POST as ask } from "@/app/api/ask/route";
import { POST as lookup } from "@/app/api/lookup/route";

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

const product = { name: "Wireless speaker", brand: "Acme", model: "", facts: ["Colour: black"], ...image };

const searched = {
  candidates: [
    {
      content: { parts: [{ text: "Likely the Acme One.\nManual: acme.example" }] },
      groundingMetadata: {
        searchEntryPoint: { renderedContent: "<div>suggestions</div>" },
        groundingChunks: [
          { web: { uri: "https://example.com/a", title: "acme.example" } },
          { web: { uri: "javascript:alert(1)", title: "bad" } },
        ],
      },
    },
  ],
};

/** Stand in for Gemini, returning whole responses, and record which model got what. */
function search(...replies: (object | number)[]) {
  process.env.GEMINI_API_KEY = "test-key";
  const sent: { url: string; body: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(init.body as string) });
    const reply = replies.shift()!;
    return typeof reply === "number" ? new Response("nope", { status: reply }) : Response.json(reply);
  }) as typeof fetch;
  return sent;
}

test("lookup searches Google with the photo and product, and returns the text as written", async () => {
  const sent = search(searched);
  const res = await lookup(request("/api/lookup", { ...product, room: "Study", location: "Desk" }));
  const body = await res.json();
  assert.equal(body.text, "Likely the Acme One.\nManual: acme.example");
  assert.equal(body.searched, true);
  assert.deepEqual(body.sources, [{ url: "https://example.com/a", title: "acme.example" }]);
  assert.equal(body.suggestions, "<div>suggestions</div>");
  assert.deepEqual(sent[0].body.tools, [{ google_search: {} }]);
  assert.match(sent[0].body.contents[0].parts[0].text, /exact model is not known/);
  assert.equal(sent[0].body.contents[0].parts[1].inline_data.data, "abc");
  assert.doesNotMatch(JSON.stringify(sent[0].body), /Study|Desk/);
});

test("lookup falls back to a model with free search", async () => {
  const sent = search(429, searched);
  const res = await lookup(request("/api/lookup", product));
  assert.equal(res.status, 200);
  assert.match(sent[1].url, /gemini-2\.5-flash-lite/);
});

test("lookup says so when Gemini did not search", async () => {
  search({ candidates: [{ content: { parts: [{ text: "From memory." }] } }] });
  const body = await (await lookup(request("/api/lookup", product))).json();
  assert.equal(body.searched, false);
});

test("lookup shows why search was refused, not just what the fallback said", async () => {
  search(400, 404);
  const res = await lookup(request("/api/lookup", product));
  const body = await res.json();
  assert.equal(res.status, 429);
  assert.match(body.error, /not included on this Gemini key/);
  assert.match(body.detail, / 400, gemini-2\.5-flash-lite 404$/);
});

test("lookup asks you to try again when the fallback breaks", async () => {
  search(429, 500);
  const res = await lookup(request("/api/lookup", product));
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /try again/);
});

test("lookup reports a quota error, and needs a key and a product", async () => {
  search(429, 429);
  assert.equal((await lookup(request("/api/lookup", product))).status, 429);
  assert.equal((await lookup(request("/api/lookup", {}))).status, 400);
  delete process.env.GEMINI_API_KEY;
  assert.equal((await lookup(request("/api/lookup", product))).status, 503);
});
