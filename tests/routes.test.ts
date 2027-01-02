import assert from "node:assert/strict";
import { afterEach, before, test } from "node:test";
import { NextRequest } from "next/server";
import { POST as look } from "@/app/api/look/route";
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

const request = (body: unknown, origin = "http://test") =>
  new NextRequest("http://test/api/look", { method: "POST", body: JSON.stringify(body), headers: { cookie, origin } });

/** Stand in for Gemini, replying with each response in turn, and record what was sent. */
function gemini(...replies: (object | number | [number, string])[]) {
  process.env.GEMINI_API_KEY = "test-key";
  const sent: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string));
    const reply = replies.shift()!;
    if (typeof reply === "number") return new Response("nope", { status: reply });
    if (Array.isArray(reply)) return new Response(reply[1], { status: reply[0] });
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] });
  }) as typeof fetch;
  return sent;
}

const image = { imageBase64: "abc", mimeType: "image/jpeg" };
const car = { name: "My car", what: "a car", ideas: ["Change the paint", "New wheels", "Add a roof box", "Tint the windows", "Lower it", "Extra"] };

test("a photo is named, with changes to suggest", async () => {
  const sent = gemini(car);
  const res = await look(request(image));
  assert.deepEqual(await res.json(), { ...car, ideas: car.ideas.slice(0, 5) });
  assert.deepEqual(sent[0].contents[0].parts[1].inline_data, { mime_type: "image/jpeg", data: "abc" });
  assert.equal(sent[0].generationConfig.responseMimeType, "application/json");
});

test("a rejected schema falls back to asking in the prompt", async (t) => {
  t.mock.method(console, "warn", () => {});
  const sent = gemini(400, car);
  assert.equal((await look(request(image))).status, 200);
  assert.equal(sent[1].generationConfig.responseJsonSchema, undefined);
  assert.match(sent[1].contents[0].parts.at(-1).text, /JSON Schema/);
});

test("looking refuses other sites and other files, explains a busy quota and needs a key", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal((await look(request(image))).status, 503);
  const sent = gemini(429);
  assert.equal((await look(request(image, "https://evil.example"))).status, 403);
  assert.equal((await look(request({ ...image, mimeType: "text/html" }))).status, 400);
  assert.equal((await look(request({}))).status, 400);
  assert.equal(sent.length, 0);
  const busy = await look(request(image));
  assert.equal(busy.status, 429);
  assert.match((await busy.json()).error, /busy/);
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

test("a live token is single use, short lived and locked to the whole session", async () => {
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
  assert.deepEqual(setup.inputAudioTranscription, {});
  assert.deepEqual(setup.contextWindowCompression, { slidingWindow: {} });
  assert.match(setup.systemInstruction.parts[0].text, /call remodel_photo first/);
  assert.match(setup.systemInstruction.parts[0].text, /Never use it to hide damage/);
  const declared = setup.tools[0].functionDeclarations;
  assert.deepEqual(
    declared.map((d: { name: string; behavior: string }) => [d.name, d.behavior]),
    [["remodel_photo", "BLOCKING"]]
  );
  assert.deepEqual(declared[0].parameters.required, ["request"]);
});

test("the live model can be changed", async () => {
  const sent = tokens();
  process.env.GEMINI_LIVE_MODEL = "gemini-live-1";
  try {
    await tourToken(tourRequest("http://test"));
  } finally {
    delete process.env.GEMINI_LIVE_MODEL;
  }
  assert.equal(sent[0].body.bidiGenerateContentSetup.model, "models/gemini-live-1");
});

test("live tokens are refused to other sites", async () => {
  const sent = tokens();
  for (const origin of ["https://elsewhere.example", "null", undefined]) {
    assert.equal((await tourToken(tourRequest(origin))).status, 403);
  }
  assert.equal(sent.length, 0);
});

test("the live session explains a missing key, a busy quota and other failures, without leaking", async () => {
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

test("a broken limiter doesn't stop the session", async (t) => {
  tokens();
  const logged = t.mock.method(console, "error", () => {});
  bind(() => Promise.reject(new Error("down")));
  assert.equal((await tourToken(visitor("1.1.1.1"))).status, 200);
  assert.equal(logged.mock.callCount(), 1);
});
