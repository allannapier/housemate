import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, before, test } from "node:test";
import { NextRequest } from "next/server";
import { POST as remodel } from "@/app/api/remodel/route";
import { SESSION_COOKIE, signSession } from "@/lib/auth";
import { bind, d1, unbind } from "./fakes";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const name of ["GEMINI_API_KEY", "GEMINI_IMAGE_MODEL", "HOME_DAILY_CLEANS"]) delete process.env[name];
  unbind();
});

let cookie = "";
before(async () => {
  process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  process.env.ALLOWED_EMAILS = "me@example.com";
  const session = await signSession({ kind: "google", email: "me@example.com", exp: Date.now() / 1000 + 600 });
  cookie = `${SESSION_COOKIE}=${session}`;
});

const post = (body: unknown, origin = "http://test") =>
  new NextRequest("http://test/api/remodel", { method: "POST", body: JSON.stringify(body), headers: { cookie, origin } });

const named = { name: "Grey sofa", things: [{ name: "Grey corner sofa", item: 0 }], gone: ["Old sofa", "Not there"] };

/** Stand in for Gemini: the image model replies with each response or status in turn, the naming with `names`. */
function gemini(replies: (object | number | [number, string])[], names: object | number = named) {
  process.env.GEMINI_API_KEY = "test-key";
  const sent: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const naming: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    if (!String(url).endsWith("/interactions")) {
      naming.push(body);
      return typeof names === "number"
        ? new Response("nope", { status: names })
        : Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(names) }] } }] });
    }
    sent.push(body);
    const reply = replies.shift()!;
    if (typeof reply === "number") return new Response("nope", { status: reply });
    if (Array.isArray(reply)) return new Response(reply[1], { status: reply[0] });
    return Response.json(reply);
  }) as typeof fetch;
  return { sent, naming };
}

const picture = { steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "image", data: "new", mime_type: "image/jpeg" }] }] };
const change = { imageBase64: "room", mimeType: "image/jpeg", subject: "Living room", request: "Add a grey sofa", have: ["Old sofa"] };
const sofa = { imageBase64: "sofa", mimeType: "image/jpeg", name: "Marlow sofa" };

test("a change is drawn and named, and Google is asked not to keep it", async () => {
  const search = {
    steps: [
      { type: "google_search_result", result: [{ search_suggestions: "<div>grey sofa</div>" }] },
      {
        type: "model_output",
        content: [
          { type: "image", data: "new", mime_type: "image/jpeg" },
          { type: "text", annotations: [{ type: "url_citation", url: "https://shop.example/sofa", title: "shop.example" }] },
        ],
      },
    ],
  };
  const { sent, naming } = gemini([search]);
  const res = await remodel(post(change));
  assert.deepEqual(await res.json(), {
    imageBase64: "new",
    mimeType: "image/jpeg",
    model: "gemini-nano-banana-3",
    found: { suggestions: "<div>grey sofa</div>", sources: [{ url: "https://shop.example/sofa", title: "shop.example" }] },
    name: "Grey sofa",
    things: [{ name: "Grey corner sofa", item: 0 }],
    gone: ["Old sofa"],
  });
  const body = sent[0];
  assert.equal(body.store, false);
  assert.deepEqual(body.tools, [{ type: "google_search", search_types: ["web_search", "image_search"] }]);
  assert.match(body.input[0].text, /"Add a grey sofa"/);
  assert.match(body.input[0].text, /Change nothing else/);
  assert.match(body.input[0].text, /Never hide damage/);
  assert.match(naming[0].contents[0].parts[0].text, /"Old sofa"/);
});

test("pictures of exact items are sent, each labelled, with the photo last, its shape kept and no search", async () => {
  const { sent } = gemini([picture]);
  const res = await remodel(post({ ...change, items: [sofa, { ...sofa, imageBase64: "shot", name: undefined }], aspectRatio: "16:9" }));
  assert.equal(res.status, 200);
  const body = sent[0];
  assert.deepEqual(
    body.input.slice(1).map((p: { text?: string; data?: string }) => p.data ?? p.text),
    ['Item to use, "Marlow sofa":', "sofa", "Item to use:", "shot", "Photograph to edit:", "room"]
  );
  assert.match(body.input[0].text, /which one/);
  assert.equal(body.response_format.aspect_ratio, "16:9");
  assert.equal(body.tools, undefined);
});

test("a change that can't be named is still drawn, called by its own words", async (t) => {
  t.mock.method(console, "error", () => {});
  gemini([picture], 500);
  const body = await (await remodel(post(change))).json();
  assert.equal(body.imageBase64, "new");
  assert.deepEqual([body.name, body.things], ["Add a grey sofa", [{ name: "Add a grey sofa", item: 0 }]]);
});

test("a key that won't search still draws the change", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { sent } = gemini([403, picture]);
  assert.equal((await remodel(post(change))).status, 200);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].tools, undefined);
  assert.equal(sent[1].model, sent[0].model);
});

test("a missing image model falls back to the next, unless one is set", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  const { sent } = gemini([404, picture]);
  assert.equal((await remodel(post({ ...change, items: [sofa] }))).status, 200);
  assert.deepEqual(sent.map((b) => b.model), ["gemini-nano-banana-3", "gemini-nano-banana-2.1"]);

  process.env.GEMINI_IMAGE_MODEL = "my-model";
  const own = gemini([404]);
  const res = await remodel(post({ ...change, items: [sofa] }));
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /isn’t available on this Gemini key/);
  assert.equal(own.sent.length, 1);
});

test("changing refuses other sites and bad input, never fakes a result, and has a cap of its own", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal((await remodel(post(change))).status, 503);
  bind({ DB: d1(new DatabaseSync(":memory:")) });
  process.env.HOME_DAILY_CLEANS = "1";
  const { sent } = gemini([picture]);
  assert.equal((await remodel(post(change, "http://elsewhere"))).status, 403);
  assert.equal((await remodel(post({ ...change, request: "  " }))).status, 400);
  assert.equal((await remodel(post({ ...change, items: [sofa, sofa, sofa, sofa] }))).status, 400);
  assert.equal((await remodel(post({ ...change, items: [{ ...sofa, mimeType: "text/html" }] }))).status, 400);
  assert.equal((await remodel(post({ ...change, items: [{ ...sofa, imageBase64: "x".repeat(2_000_001) }] }))).status, 413);
  assert.equal(sent.length, 0);
  assert.equal((await remodel(post(change))).status, 200);
  assert.equal((await remodel(post(change))).status, 429);
});
