import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";

afterEach(() => {
  delete process.env.SITE_PASSWORD;
});

const visit = (path: string, init?: ConstructorParameters<typeof NextRequest>[1]) =>
  middleware(new NextRequest(`https://test${path}`, init));

const login = (password: string) =>
  visit("/login", { method: "POST", body: new URLSearchParams({ password }) });

const passed = (res: Response) => res.headers.get("x-middleware-next") === "1";

test("the site is open when no password is set", async () => {
  assert.ok(passed(await visit("/api/ask", { method: "POST" })));
});

test("pages and APIs are closed without the password", async () => {
  process.env.SITE_PASSWORD = "open sesame";
  const page = await visit("/");
  assert.equal(page.status, 401);
  assert.match(await page.text(), /type="password"/);
  for (const path of ["/api/analyse", "/api/ask", "/api/lookup", "/api/tour/token"]) {
    const res = await visit(path, { method: "POST" });
    assert.equal(res.status, 401);
    assert.ok((await res.json()).error);
  }
});

test("the right password lets you in, a wrong one doesn't", async () => {
  process.env.SITE_PASSWORD = "open sesame";
  const wrong = await login("guess");
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get("set-cookie"), null);

  const right = await login("open sesame");
  assert.equal(right.status, 303);
  const set = right.headers.get("set-cookie")!;
  assert.match(set, /HttpOnly/i);
  assert.match(set, /Secure/i);
  assert.doesNotMatch(set, /sesame/);

  const cookie = set.split(";")[0];
  assert.ok(passed(await visit("/api/ask", { method: "POST", headers: { cookie } })));

  // Changing the password signs everyone out.
  process.env.SITE_PASSWORD = "new one";
  assert.equal((await visit("/", { headers: { cookie } })).status, 401);
});
