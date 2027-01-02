import assert from "node:assert/strict";
import { afterEach, before, test } from "node:test";
import { NextRequest } from "next/server";
import { POST as analyse } from "@/app/api/analyse/route";
import { POST as ask } from "@/app/api/ask/route";
import { POST as lookup } from "@/app/api/lookup/route";
import { POST as tourToken } from "@/app/api/tour/token/route";
import { SESSION_COOKIE, signSession } from "@/lib/auth";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.GEMINI_API_KEY;
  delete (globalThis as any)[cloudflare]; // eslint-disable-line @typescript-eslint/no-explicit-any
});

/** Where OpenNext puts the Worker's bindings. */
const cloudflare = Symbol.for("__cloudflare-context__");

/** The routes count use against whoever is signed in. */
let cookie = "";
before(async () => {
  process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  process.env.ALLOWED_EMAILS = "me@example.com";
  const session = await signSession({ kind: "google", email: "me@example.com", exp: Date.now() / 1000 + 600 });
  cookie = `${SESSION_COOKIE}=${session}`;
});

const request = (url: string, body: unknown) =>
  new NextRequest(`http://test${url}`, { method: "POST", body: JSON.stringify(body), headers: { cookie } });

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

test("lookup reports a quota error, and needs a key and a product", async () => {
  search(429, 429);
  assert.equal((await lookup(request("/api/lookup", product))).status, 429);
  assert.equal((await lookup(request("/api/lookup", {}))).status, 400);
  delete process.env.GEMINI_API_KEY;
  assert.equal((await lookup(request("/api/lookup", product))).status, 503);
});

const tourRequest = (origin?: string) =>
  new NextRequest("http://test/api/tour/token", { method: "POST", headers: origin ? { origin, cookie } : { cookie } });

/** Stand in for Google's token service. */
function tokens(status = 200) {
  process.env.GEMINI_API_KEY = "test-key";
  const sent: { url: string; headers: Record<string, string>; body: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    return status === 200 ? Response.json({ name: "auth_tokens/abc" }) : new Response("nope test-key", { status });
  }) as typeof fetch;
  return sent;
}

test("a tour token is single use, short lived and locked to the whole session", async () => {
  const sent = tokens();
  const before = Date.now();
  const res = await tourToken(tourRequest("http://test"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const reply = await res.text();
  assert.deepEqual(JSON.parse(reply), { token: "auth_tokens/abc", model: "gemini-4-live" });
  assert.doesNotMatch(reply, /test-key/);

  assert.equal(sent[0].url, "https://generativelanguage.googleapis.com/v1beta/auth_tokens");
  assert.equal(sent[0].headers["x-goog-api-key"], "test-key");
  const { uses, expireTime, bidiGenerateContentSetup: setup, fieldMask } = sent[0].body;
  assert.equal(uses, 1);
  const life = Date.parse(expireTime) - before;
  assert.ok(life > 9.9 * 60_000 && life < 10.1 * 60_000);
  // An empty field mask makes Google take the setup from the token alone.
  assert.equal(fieldMask, undefined);
  assert.equal(setup.model, "models/gemini-4-live");
  assert.deepEqual(setup.generationConfig, { responseModalities: ["AUDIO"] }); // no thinking setting
  assert.deepEqual(setup.outputAudioTranscription, {});
  assert.deepEqual(setup.contextWindowCompression, { slidingWindow: {} });
  assert.match(setup.systemInstruction.parts[0].text, /call save_item first/);
  assert.match(setup.systemInstruction.parts[0].text, /Never record serial numbers/);
  assert.match(setup.systemInstruction.parts[0].text, /Gas Safe/);
  assert.match(setup.systemInstruction.parts[0].text, /call update_item first/);
  assert.match(setup.systemInstruction.parts[0].text, /give both room and location/);
  const declared = setup.tools[0].functionDeclarations;
  assert.deepEqual(
    declared.map((d: { name: string; behavior: string }) => [d.name, d.behavior]),
    [
      ["start_room", "BLOCKING"],
      ["save_item", "BLOCKING"],
      ["update_item", "BLOCKING"],
      ["clean_photo", "BLOCKING"],
      ["remodel_photo", "BLOCKING"],
    ]
  );
  assert.deepEqual(declared[1].parameters.properties.kind.enum, ["place", "appliance", "utility"]);
  assert.deepEqual(declared[2].parameters.required, ["number"]);
  assert.deepEqual(declared[3].parameters.required, ["request"]);
  assert.deepEqual(declared[4].parameters.required, ["request"]);
  assert.deepEqual(declared[3].parameters.properties.mode.enum, ["tidy", "staged"]);
  assert.match(setup.systemInstruction.parts[0].text, /call clean_photo first/);
});

test("the tour model can be changed", async () => {
  const sent = tokens();
  process.env.GEMINI_LIVE_MODEL = "gemini-live-1";
  try {
    await tourToken(tourRequest("http://test"));
  } finally {
    delete process.env.GEMINI_LIVE_MODEL;
  }
  assert.equal(sent[0].body.bidiGenerateContentSetup.model, "models/gemini-live-1");
});

test("tour tokens are refused to other sites", async () => {
  const sent = tokens();
  for (const origin of ["https://elsewhere.example", "null", undefined]) {
    assert.equal((await tourToken(tourRequest(origin))).status, 403);
  }
  assert.equal(sent.length, 0);
});

test("the tour explains a missing key, a busy quota and other failures, without leaking", async () => {
  assert.equal((await tourToken(tourRequest("http://test"))).status, 503);
  for (const [status, expected, message] of [[429, 429, /busy/], [400, 502, /try again/]] as const) {
    tokens(status);
    const res = await tourToken(tourRequest("http://test"));
    assert.equal(res.status, expected);
    const body = await res.text();
    assert.match(body, message);
    assert.doesNotMatch(body, /test-key/);
  }
});

/** Put a stand-in for Cloudflare's rate limiter where the route looks for it. */
function bind(limit: (options: { key: string }) => Promise<{ success: boolean }>) {
  // A database that counts everything as within the daily caps (limits.test.ts tests those).
  const statement = { bind: () => statement };
  const DB = { prepare: () => statement, batch: async () => [{ results: [] }, { results: [{ used: 1 }] }] };
  (globalThis as any)[cloudflare] = { env: { TOUR_LIMITER: { limit }, DB } }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** A limiter allowing `most` requests per key. Returns the keys it was asked about. */
function limiter(most: number) {
  const keys: string[] = [];
  bind(async ({ key }) => {
    keys.push(key);
    return { success: keys.filter((k) => k === key).length <= most };
  });
  return keys;
}

const visitor = (ip: string, origin = "http://test") =>
  new NextRequest("http://test/api/tour/token", { method: "POST", headers: { origin, cookie, "cf-connecting-ip": ip } });

test("a visitor over the limit is refused without asking Google", async () => {
  const sent = tokens();
  const keys = limiter(1);
  assert.equal((await tourToken(visitor("1.1.1.1"))).status, 200);

  const res = await tourToken(visitor("1.1.1.1"));
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: "Too many tries. Wait a minute." });
  assert.equal(sent.length, 1);

  assert.equal((await tourToken(visitor("2.2.2.2"))).status, 200);
  assert.deepEqual(keys, ["1.1.1.1", "1.1.1.1", "2.2.2.2"]);
});

test("other sites' requests don't use up a visitor's limit", async () => {
  tokens();
  const keys = limiter(1);
  assert.equal((await tourToken(visitor("1.1.1.1", "https://evil.example"))).status, 403);
  assert.deepEqual(keys, []);
  assert.equal((await tourToken(visitor("1.1.1.1"))).status, 200);
});

test("a broken limiter doesn't stop the tour", async (t) => {
  tokens();
  const logged = t.mock.method(console, "error", () => {});
  bind(() => Promise.reject(new Error("down")));
  assert.equal((await tourToken(visitor("1.1.1.1"))).status, 200);
  assert.equal(logged.mock.callCount(), 1);
});
