import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { POST as demo } from "@/app/auth/demo/route";
import { GET as start } from "@/app/auth/google/route";
import { GET as callback } from "@/app/auth/google/callback/route";
import { POST as signout } from "@/app/auth/signout/route";
import { readSession, SESSION_COOKIE, signSession } from "@/lib/auth";
import { middleware } from "@/middleware";

const VARS = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "ALLOWED_EMAILS", "DEMO_KEY"];
const realFetch = globalThis.fetch;

beforeEach(() => {
  process.env.GOOGLE_CLIENT_ID = "client-id";
  process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  process.env.ALLOWED_EMAILS = "me@example.com, Friend@Example.com";
  process.env.DEMO_KEY = "judges";
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const name of VARS) delete process.env[name];
});

const request = (path: string, init?: ConstructorParameters<typeof NextRequest>[1]) =>
  new NextRequest(`https://test${path}`, init);
const form = (path: string, fields: Record<string, string>, cookie = "") =>
  request(path, { method: "POST", body: new URLSearchParams(fields), headers: { cookie } });

const visit = (path: string, cookie = "") => middleware(request(path, { headers: { cookie } }));
const passed = (res: Response) => res.headers.get("x-middleware-next") === "1";
const location = (res: Response) => res.headers.get("location");
/** The session cookie a response sets, as the browser would send it back. */
const sessionFrom = (res: Response) =>
  res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(";")[0] ?? "";
const read = (cookie: string) => readSession(cookie.split("=")[1]);

const APIS = ["/api/analyse", "/api/ask", "/api/lookup", "/api/tour/token"];
const soon = () => Date.now() / 1000 + 60;

/** Come back from Google, with its token endpoint answering with these claims. */
async function google(claims: object, { state = "s1", cookie = "s1:" } = {}) {
  const sent: URLSearchParams[] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(new URLSearchParams(init.body as string));
    const token = {
      iss: "https://accounts.google.com",
      aud: "client-id",
      exp: soon(),
      email: "me@example.com",
      email_verified: true,
      ...claims,
    };
    return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(token)).toString("base64url")}.y` });
  }) as typeof fetch;
  const res = await callback(
    request(`/auth/google/callback?code=c1&state=${state}`, { headers: { cookie: `housemate_oauth=${cookie}` } })
  );
  return { res, sent };
}

test("pages and APIs are closed to anyone without a session", async () => {
  const page = await visit("/");
  assert.equal(page.status, 401);
  const html = await page.text();
  assert.match(html, /Sign in with Google/);
  assert.doesNotMatch(html, /\/auth\/demo|password/);
  for (const path of APIS) {
    const res = await visit(path);
    assert.equal(res.status, 401);
    assert.ok((await res.json()).error);
  }
  assert.equal((await visit("/login")).status, 401);
});

test("with no sign-in set up the site is open to everyone", async () => {
  for (const name of VARS) delete process.env[name];
  assert.ok(passed(await visit("/")));
  for (const path of APIS) assert.ok(passed(await visit(path)));
  // Half a Google client is no sign-in either.
  process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  assert.ok(passed(await visit("/")));
});

test("the open API still refuses other sites' pages", async () => {
  for (const name of VARS) delete process.env[name];
  const from = (origin: string) => middleware(request("/api/ask", { method: "POST", headers: { origin, host: "test" } }));
  assert.ok(passed(await from("https://test")));
  for (const origin of ["https://evil.example", "null"]) assert.equal((await from(origin)).status, 403);
});

test("Demo is shown only through the demo link", async () => {
  for (const path of ["/", "/?demo=", "/?demo=guess"]) {
    assert.doesNotMatch(await (await visit(path)).text(), /\/auth\/demo/);
  }
  assert.match(await (await visit("/?demo=judges")).text(), /action="\/auth\/demo"/);

  assert.equal(sessionFrom(await demo(form("/auth/demo", { key: "guess" }))), "");
  delete process.env.DEMO_KEY;
  assert.equal(sessionFrom(await demo(form("/auth/demo", { key: "" }))), "");
});

test("every demo is a new one, and ends when the link is changed", async () => {
  const first = await demo(form("/auth/demo", { key: "judges" }));
  assert.equal(location(first), "/");
  const cookie = sessionFrom(first);
  assert.match(first.headers.get("set-cookie")!, /HttpOnly/i);
  assert.match(first.headers.get("set-cookie")!, /Secure/i);
  assert.doesNotMatch(first.headers.get("set-cookie")!, /Max-Age|Expires/i);
  assert.ok(passed(await visit("/api/ask", cookie)));

  const second = await read(sessionFrom(await demo(form("/auth/demo", { key: "judges" }))));
  const session = await read(cookie);
  assert.equal(session?.kind, "demo");
  assert.notEqual(session?.kind === "demo" && session.id, second?.kind === "demo" && second.id);

  // Leaving goes back to the screen with the Demo button.
  const left = await signout(form("/auth/signout", {}, cookie));
  assert.equal(location(left), "/?demo=judges");
  assert.equal(sessionFrom(left), `${SESSION_COOKIE}=`);

  process.env.DEMO_KEY = "changed";
  assert.equal((await visit("/", cookie)).status, 401);
});

test("sign in goes to Google with a state to check on the way back", async () => {
  const res = await start(request("/auth/google?demo=judges", { headers: { host: "test" } }));
  const url = new URL(location(res)!);
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("client_id"), "client-id");
  assert.equal(url.searchParams.get("redirect_uri"), "https://test/auth/google/callback");
  assert.equal(url.searchParams.get("scope"), "openid email");
  const state = url.searchParams.get("state")!;
  assert.match(res.headers.get("set-cookie")!, new RegExp(`housemate_oauth=${state}%3Ajudges`));
});

test("an approved Google account signs in, and out", async () => {
  const { res, sent } = await google({ email: "friend@example.com" });
  assert.equal(location(res), "/");
  assert.equal(sent[0].get("code"), "c1");
  assert.equal(sent[0].get("client_secret"), "client-secret");
  const cookie = sessionFrom(res);
  assert.match(res.headers.get("set-cookie")!, /Max-Age=2592000/i);
  assert.ok(passed(await visit("/", cookie)));
  for (const path of APIS) assert.ok(passed(await visit(path, cookie)));

  const left = await signout(form("/auth/signout", {}, cookie));
  assert.equal(location(left), "/");
  assert.equal(sessionFrom(left), `${SESSION_COOKIE}=`);

  // Taking them off the list signs them out too.
  process.env.ALLOWED_EMAILS = "me@example.com";
  assert.equal((await visit("/", cookie)).status, 401);
});

test("other Google accounts are refused, with a line saying so", async () => {
  const { res } = await google({ email: "stranger@example.com" }, { cookie: "s1:judges" });
  assert.equal(location(res), "/?demo=judges&error=refused");
  assert.equal(sessionFrom(res), "");
  assert.match(await (await visit("/?error=refused")).text(), /isn’t approved/);
});

test("a sign-in that doesn't check out is turned away", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const claims of [{ aud: "someone-else" }, { iss: "https://evil.example" }, { exp: 1 }, { email_verified: false }]) {
    const { res } = await google(claims);
    assert.equal(location(res), "/?error=failed");
    assert.equal(sessionFrom(res), "");
  }
  for (const wrong of [{ state: "other" }, { cookie: "" }]) {
    const { res, sent } = await google({}, wrong);
    assert.equal(location(res), "/?error=failed");
    assert.equal(sent.length, 0);
  }
  const cancelled = await callback(request("/auth/google/callback?error=access_denied"));
  assert.equal(location(cancelled), "/");
});

test("sessions can't be forged, altered or used after they expire", async () => {
  const real = await signSession({ kind: "google", email: "me@example.com", exp: soon() });
  assert.ok(await readSession(real));
  const [, signature] = real.split(".");
  const other = Buffer.from(JSON.stringify({ kind: "google", email: "friend@example.com", exp: soon() })).toString("base64url");
  assert.equal(await readSession(`${other}.${signature}`), null);
  assert.equal(await readSession("nonsense"), null);
  assert.equal(await readSession("non.sense"), null);
  assert.equal(await readSession(await signSession({ kind: "google", email: "me@example.com", exp: 1 })), null);

  // A demo's signature is no good for a Google session.
  const asDemo = await signSession({ kind: "demo", id: "d", exp: soon() });
  assert.equal(await readSession(`${other}.${asDemo.split(".")[1]}`), null);

  process.env.GOOGLE_CLIENT_SECRET = "another";
  assert.equal(await readSession(real), null);
});
