import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { POST as analyse } from "@/app/api/analyse/route";
import { POST as ask } from "@/app/api/ask/route";
import { POST as lookup } from "@/app/api/lookup/route";
import { POST as tourToken } from "@/app/api/tour/token/route";
import { SESSION_COOKIE, signSession, type Session } from "@/lib/auth";
import type { Database } from "@/lib/limits";

const ENV = {
  GEMINI_API_KEY: "test-key",
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
  ALLOWED_EMAILS: "me@example.com, friend@example.com",
  DEMO_KEY: "judges",
};
const LIMITS = ["DEMO_DAILY_LIMIT", "ALL_DEMOS_DAILY_LIMIT", "HOME_DAILY_LIMIT", "VISITOR_DAILY_LIMIT", "ALL_VISITORS_DAILY_LIMIT"];
/** Where OpenNext puts the Worker's bindings. */
const cloudflare = Symbol.for("__cloudflare-context__");
const bind = (env: object) => ((globalThis as any)[cloudflare] = { env }); // eslint-disable-line @typescript-eslint/no-explicit-any

const realFetch = globalThis.fetch;
/** Requests that reached Gemini. */
let calls = 0;
let sqlite: DatabaseSync;

/** D1 is SQLite, so this runs the real statements. */
function d1(db: DatabaseSync): Database {
  type Bound = { sql: string; values: any[]; bind: (...values: any[]) => Bound }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const statement = (sql: string, values: any[] = []): Bound => ({ sql, values, bind: (...v) => statement(sql, v) }); // eslint-disable-line @typescript-eslint/no-explicit-any
  return {
    prepare: (sql) => statement(sql),
    batch: async (statements) => (statements as Bound[]).map((s) => ({ results: db.prepare(s.sql).all(...s.values) })),
  };
}

beforeEach(() => {
  Object.assign(process.env, ENV);
  sqlite = new DatabaseSync(":memory:");
  bind({ DB: d1(sqlite) });
  calls = 0;
  globalThis.fetch = (async (url: string) => {
    calls++;
    return String(url).includes("auth_tokens")
      ? Response.json({ name: "auth_tokens/abc" })
      : Response.json({ candidates: [{ content: { parts: [{ text: "{}" }] } }] });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const name of [...Object.keys(ENV), ...LIMITS]) delete process.env[name];
  delete (globalThis as any)[cloudflare]; // eslint-disable-line @typescript-eslint/no-explicit-any
});

const exp = () => Date.now() / 1000 + 600;
const demo = (id: string): Session => ({ kind: "demo", id, exp: exp() });
const home = (email = "me@example.com"): Session => ({ kind: "google", email, exp: exp() });

const ROUTES = {
  photo: [analyse, { imageBase64: "abc", mimeType: "image/jpeg" }],
  question: [ask, { question: "Where?", records: [] }],
  lookup: [lookup, { name: "Boiler" }],
  tour: [tourToken, {}],
} as const;

async function send(route: keyof typeof ROUTES, session: Session | null, body?: object, address = "203.0.113.1") {
  const [post, usual] = ROUTES[route];
  const headers: Record<string, string> = { origin: "http://test", "cf-connecting-ip": address };
  if (session) headers.cookie = `${SESSION_COOKIE}=${await signSession(session)}`;
  const res = await post(
    new NextRequest("http://test/api", { method: "POST", body: JSON.stringify(body ?? usual), headers })
  );
  const { error } = (await res.json()) as { error?: string };
  return { status: res.status, error };
}

/** Send photos one after another and return their statuses. */
async function photos(session: Session, count: number) {
  const statuses = [];
  for (let i = 0; i < count; i++) statuses.push((await send("photo", session)).status);
  return statuses;
}

test("photos, questions, lookups and tours all count against one demo", async () => {
  process.env.DEMO_DAILY_LIMIT = "4";
  for (const route of Object.keys(ROUTES) as (keyof typeof ROUTES)[]) {
    assert.notEqual((await send(route, demo("a"))).status, 429);
  }
  const before = calls;
  for (const route of Object.keys(ROUTES) as (keyof typeof ROUTES)[]) {
    assert.deepEqual(await send(route, demo("a")), { status: 429, error: "This demo has reached today’s limit." });
  }
  assert.equal(calls, before);
  assert.equal((await send("photo", demo("b"))).status, 200);
});

test("the starting caps are 30 a demo, 300 for all demos and 200 a home", async () => {
  assert.deepEqual(await photos(demo("a"), 31), [...Array(30).fill(200), 429]);
  for (let i = 1; i < 10; i++) await photos(demo(`more-${i}`), 30);
  assert.deepEqual(await send("photo", demo("late")), {
    status: 429,
    error: "The demo has reached today’s limit. Try again tomorrow.",
  });

  // Demos being used up does not touch the real home, which has its own count.
  assert.deepEqual(await photos(home(), 201), [...Array(200).fill(200), 429]);
  assert.equal((await send("question", home("Me@Example.com"))).error, "You’ve reached today’s limit. Try again tomorrow.");
  assert.equal((await send("photo", home("friend@example.com"))).status, 200);
});

test("requests at once can't pass the cap", async () => {
  process.env.HOME_DAILY_LIMIT = "3";
  const replies = await Promise.all(Array.from({ length: 10 }, () => send("question", home())));
  assert.equal(replies.filter((r) => r.status === 200).length, 3);
  assert.equal(calls, 3);
});

test("a demo over its own cap doesn't use up the shared one", async () => {
  process.env.DEMO_DAILY_LIMIT = "1";
  process.env.ALL_DEMOS_DAILY_LIMIT = "2";
  assert.deepEqual(await photos(demo("a"), 3), [200, 429, 429]);
  assert.deepEqual(await photos(demo("b"), 1), [200]);
});

test("counts start again the next day", async (t) => {
  process.env.HOME_DAILY_LIMIT = "1";
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-02T23:59:00Z") });
  assert.deepEqual(await photos(home(), 2), [200, 429]);
  t.mock.timers.setTime(Date.parse("2027-01-03T00:01:00Z"));
  assert.deepEqual(await photos(home(), 2), [200, 429]);
});

test("requests that never reach Gemini aren't counted", async () => {
  process.env.HOME_DAILY_LIMIT = "1";
  assert.equal((await send("photo", home(), {})).status, 400);
  assert.equal((await send("question", home(), {})).status, 400);
  assert.equal((await send("lookup", home(), {})).status, 400);
  assert.deepEqual(await photos(home(), 2), [200, 429]);
});

test("without a session nothing reaches Gemini", async () => {
  for (const route of Object.keys(ROUTES) as (keyof typeof ROUTES)[]) {
    assert.equal((await send(route, null)).status, 401);
  }
  assert.equal(calls, 0);
});

test("when use can't be counted, demos stop and the owner carries on", async (t) => {
  t.mock.method(console, "error", () => {});
  const down: Database = { prepare: d1(sqlite).prepare, batch: () => Promise.reject(new Error("down")) };
  for (const env of [{}, { DB: down }]) {
    bind(env);
    assert.equal((await send("photo", demo("a"))).status, 503);
    assert.equal((await send("photo", home())).status, 200);
  }
});

test("with no sign-in, each address has its own cap and all share another", async () => {
  delete process.env.GOOGLE_CLIENT_SECRET;
  process.env.VISITOR_DAILY_LIMIT = "2";
  process.env.ALL_VISITORS_DAILY_LIMIT = "3";
  const from = (address: string) => send("photo", null, undefined, address);
  assert.equal((await from("198.51.100.7")).status, 200);
  assert.equal((await from("198.51.100.7")).status, 200);
  assert.deepEqual(await from("198.51.100.7"), { status: 429, error: "You’ve reached today’s limit. Try again tomorrow." });
  assert.equal((await from("198.51.100.8")).status, 200);
  assert.deepEqual(await from("198.51.100.9"), {
    status: 429,
    error: "Showhome has reached today’s limit. Try again tomorrow.",
  });
  assert.equal(calls, 3);
  // Addresses themselves are never stored.
  const scopes = sqlite.prepare("SELECT scope FROM gemini_usage").all().map((row) => String(row.scope));
  assert.ok(scopes.some((s) => /^visitor:[0-9a-f]{24}$/.test(s)));
  assert.ok(!scopes.some((s) => s.includes("198.51")));
});

test("with no sign-in, nothing reaches Gemini uncounted", async (t) => {
  t.mock.method(console, "error", () => {});
  delete process.env.GOOGLE_CLIENT_SECRET;
  bind({});
  assert.equal((await send("photo", null)).status, 503);
  assert.equal(calls, 0);
});
