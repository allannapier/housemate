import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { POST as save } from "@/app/api/home/route";
import { GET as getPhoto, PUT as putPhoto } from "@/app/api/photos/[id]/route";
import { ACCOUNT_HEADER } from "@/lib/accountHeader";
import { SESSION_COOKIE, signSession, type Session } from "@/lib/auth";
import { applyChanges, changes, hasChanges, noEntries, type Entries } from "@/lib/changes";
import type { HouseRecord } from "@/lib/types";
import { bind, d1, r2, unbind } from "./fakes";

const ENV = { GOOGLE_CLIENT_ID: "client-id", GOOGLE_CLIENT_SECRET: "client-secret", ALLOWED_EMAILS: "me@example.com, you@example.com", DEMO_KEY: "judges" };
const ME = "me@example.com";
const YOU = "you@example.com";
let photos: ReturnType<typeof r2>;

beforeEach(() => {
  Object.assign(process.env, ENV);
  photos = r2();
  bind({ DB: d1(), PHOTOS: photos });
});
afterEach(() => {
  for (const name of Object.keys(ENV)) delete process.env[name];
  unbind();
});

const card = (id: string, extra: Partial<HouseRecord> = {}): HouseRecord => ({
  id, kind: "appliance", name: id, room: "Kitchen", location: "Kitchen", items: [], ...extra,
});
const home = (...records: HouseRecord[]): Entries => ({ records, reminders: [] });

const exp = () => Date.now() / 1000 + 600;
const account = (email: string): Session => ({ kind: "google", email, exp: exp() });

async function request(url: string, session: Session | null, claims: string, init: { method?: string; body?: BodyInit; type?: string } = {}) {
  const headers: Record<string, string> = { [ACCOUNT_HEADER]: encodeURIComponent(claims) };
  if (session) headers.cookie = `${SESSION_COOKIE}=${await signSession(session)}`;
  if (init.type) headers["content-type"] = init.type;
  return new NextRequest(`http://test${url}`, { method: init.method, body: init.body, headers });
}

/** One device: its copy of the home and what it last heard from the server. */
function device(email: string) {
  const d = {
    home: noEntries(),
    base: noEntries(),
    async sync() {
      const body = JSON.stringify(changes(d.base, d.home));
      const res = await save(await request("/api/home", account(email), email, { method: "POST", body }));
      assert.equal(res.status, 200);
      d.base = d.home = await res.json();
      return d.home.records.map((r) => r.name);
    },
  };
  return d;
}

const upload = async (email: string, id: string, type = "image/jpeg", body: BodyInit = "pixels") =>
  putPhoto(await request(`/api/photos/${id}`, account(email), email, { method: "PUT", type, body }), {
    params: Promise.resolve({ id }),
  });
const download = async (email: string, id: string) =>
  getPhoto(await request(`/api/photos/${id}`, account(email), email), { params: Promise.resolve({ id }) });

test("a home saved on one device appears on another, newest card first", async () => {
  const phone = device(ME);
  phone.home = {
    records: [card("boiler"), card("drawer", { items: [{ id: "i", name: "Passports" }] })],
    reminders: [{ id: "r", title: "Service", due: "2028-01-01", category: "service", recordId: "boiler" }],
  };
  await phone.sync();

  const laptop = device(ME);
  assert.deepEqual(await laptop.sync(), ["boiler", "drawer"]);
  assert.deepEqual(laptop.home, phone.home);

  laptop.home = applyChanges(laptop.home, changes(noEntries(), home(card("stopcock"))));
  await laptop.sync();
  assert.deepEqual(await phone.sync(), ["stopcock", "boiler", "drawer"]);
});

test("a device that has been away doesn't undo other changes", async () => {
  const phone = device(ME);
  phone.home = home(card("boiler"), card("oven"));
  await phone.sync();
  const laptop = device(ME);
  await laptop.sync();

  phone.home = home(card("boiler", { name: "Combi" }));
  await phone.sync();
  laptop.home = { records: [card("meter"), ...laptop.home.records], reminders: [] };
  assert.deepEqual(await laptop.sync(), ["meter", "Combi"]);
});

test("one account can't read or change another's home or photos", async () => {
  const mine = device(ME);
  mine.home = home(card("boiler", { photoId: "p1" }));
  await mine.sync();
  assert.equal((await upload(ME, "p1")).status, 200);
  assert.equal(await (await download(ME, "p1")).text(), "pixels");

  const yours = device(YOU);
  assert.deepEqual(await yours.sync(), []);
  assert.equal((await download(YOU, "p1")).status, 404);
  // The same ids in another home are other things altogether.
  await upload(YOU, "p1", "image/jpeg", "yours");
  yours.home = home(card("boiler", { name: "Yours", photoId: "p1" }));
  await yours.sync();
  yours.home = noEntries();
  await yours.sync();
  assert.deepEqual(await mine.sync(), ["boiler"]);
  assert.equal(await (await download(ME, "p1")).text(), "pixels");
});

test("only the signed-in account the page was loaded for gets through", async () => {
  const body = JSON.stringify(changes(noEntries(), home(card("boiler"))));
  const send = async (session: Session | null, claims: string) =>
    (await save(await request("/api/home", session, claims, { method: "POST", body }))).status;

  assert.equal(await send(null, ME), 401);
  assert.equal(await send({ kind: "demo", id: "d", exp: exp() }, ME), 403);
  assert.equal(await send(account("stranger@example.com"), "stranger@example.com"), 401);
  // A page left open as someone else.
  assert.equal(await send(account(YOU), ME), 409);
  assert.deepEqual(await device(YOU).sync(), []);
});

test("a deleted card's photo goes too, unless another card shows it", async () => {
  const phone = device(ME);
  phone.home = home(card("boiler", { photoId: "p1" }), card("valve", { photoId: "p1" }));
  await upload(ME, "p1");
  await phone.sync();

  phone.home = home(card("valve", { photoId: "p1" }));
  await phone.sync();
  assert.equal(photos.keys().length, 1);
  phone.home = noEntries();
  await phone.sync();
  assert.deepEqual(photos.keys(), []);
});

test("a big home is saved whole", async () => {
  const phone = device(ME);
  phone.home = home(...Array.from({ length: 40 }, (_, i) => card(`c${i}`, { notes: "x".repeat(60_000) })));
  await phone.sync();
  assert.deepEqual(await device(ME).sync(), phone.home.records.map((r) => r.name));
});

test("only photos are kept, and only changes are accepted", async (t) => {
  assert.equal((await upload(ME, "p1", "image/svg+xml")).status, 415);
  assert.equal((await upload(ME, "p1", "text/html")).status, 415);
  assert.equal((await upload(ME, "../x")).status, 415);
  for (const body of ["", "{}", JSON.stringify({ put: { records: [{}], reminders: [] }, remove: { records: [], reminders: [] } })]) {
    assert.equal((await save(await request("/api/home", account(ME), ME, { method: "POST", body }))).status, 400);
  }
  t.mock.method(console, "error", () => {});
  bind({});
  const res = await save(await request("/api/home", account(ME), ME, { method: "POST", body: "{}" }));
  assert.equal(res.status, 503);
});

test("changes made while a save was on its way are kept", () => {
  const sent = home(card("boiler"));
  const now = home(card("oven"), card("boiler", { name: "Combi" }));
  const server = home(card("meter"), card("boiler"));
  const merged = applyChanges(server, changes(sent, now));
  assert.deepEqual(merged.records.map((r) => r.name), ["oven", "meter", "Combi"]);
  assert.equal(hasChanges(changes(server, server)), false);
});
