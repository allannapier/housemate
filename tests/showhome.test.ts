import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, before, test } from "node:test";
import { NextRequest } from "next/server";
import { POST as clean } from "@/app/api/clean/route";
import { POST as listing } from "@/app/api/listing/route";
import { POST as remodel } from "@/app/api/remodel/route";
import { SESSION_COOKIE, signSession } from "@/lib/auth";
import { cleaningPrompt } from "@/lib/cleaning";
import { fileName, tagAiStaged } from "@/lib/exportImage";
import { filmedRooms, MAX_FRAMES, nameRoom, offer, pin, type FilmedRoom } from "@/lib/frames";
import { disclosure, listingFacts } from "@/lib/listing";
import { cancelCalls, newLog, runCalls } from "@/lib/live";
import { momentAt, panCrop, reelLength, reelPlan } from "@/lib/reel";
import {
  addDesign,
  addRooms,
  cleanedOf,
  closestRatio,
  designBase,
  emptyShoot,
  exampleShoot,
  moveRoom,
  newRoom,
  newShot,
  photoIds,
  setCleaned,
  undoDesign,
  withoutLastDesign,
} from "@/lib/shoot";
import type { HouseRecord } from "@/lib/types";
import { roomFacts } from "@/lib/useShoot";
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

const post = (url: string, body: unknown, origin = "http://test") =>
  new NextRequest(`http://test${url}`, { method: "POST", body: JSON.stringify(body), headers: { cookie, origin } });

/** Stand in for Gemini, replying with each response or status in turn. */
function gemini(...replies: (object | number | [number, string])[]) {
  process.env.GEMINI_API_KEY = "test-key";
  const sent: { url: string; body: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(init.body as string) });
    const reply = replies.shift()!;
    if (typeof reply === "number") return new Response("nope", { status: reply });
    if (Array.isArray(reply)) return new Response(reply[1], { status: reply[0] });
    return Response.json(reply);
  }) as typeof fetch;
  return sent;
}

const picture = { steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "image", data: "clean", mime_type: "image/jpeg" }] }] };
const photo = { imageBase64: "messy", mimeType: "image/jpeg", room: "Kitchen", mode: "tidy" };

test("cleaning sends the photo and the truth rules, and asks Google not to keep it", async () => {
  const sent = gemini(picture);
  const res = await clean(post("/api/clean", { ...photo, keep: ["Boiler"], defects: ["Crack by the window"] }));
  assert.deepEqual(await res.json(), { imageBase64: "clean", mimeType: "image/jpeg", model: "gemini-nano-banana-3" });
  const { url, body } = sent[0];
  assert.match(url, /\/v1beta\/interactions$/);
  assert.equal(body.store, false);
  assert.deepEqual(body.input[1], { type: "image", mime_type: "image/jpeg", data: "messy" });
  assert.equal(body.response_format.type, "image");
  assert.equal(body.response_format.aspect_ratio, undefined); // the framing stays the photo's own
  const prompt = body.input[0].text;
  assert.match(prompt, /KEEP THE HOUSE EXACTLY/);
  assert.match(prompt, /cracks, damp/);
  assert.match(prompt, /Boiler/);
  assert.match(prompt, /Crack by the window/);
  assert.match(prompt, /TIDY/);
});

test("what the owner asked to have cleared is passed on, under the truth rules", async () => {
  const sent = gemini(picture);
  await clean(post("/api/clean", { ...photo, request: "Remove the clutter from the table" }));
  const prompt = sent[0].body.input[0].text;
  assert.match(prompt, /as far as the rules above allow/);
  assert.match(prompt, /"Remove the clutter from the table"/);
  assert.doesNotMatch(cleaningPrompt({ room: "Hall", mode: "tidy", style: "bright", keep: [], defects: [] }), /owner asked/);
});

test("staged mode adds only generic styling, in the chosen style", () => {
  const prompt = cleaningPrompt({ room: "Bedroom", mode: "staged", style: "scandi", keep: [], defects: [] });
  assert.match(prompt, /Never add furniture or appliances/);
  assert.match(prompt, /Scandinavian/);
  assert.match(prompt, /Do not add a second bed/);
});

test("a missing image model falls back to the next, unless one is set", async () => {
  const sent = gemini(404, picture);
  const res = await clean(post("/api/clean", photo));
  assert.equal((await res.json()).model, "gemini-nano-banana-2.1");
  assert.equal(sent.length, 2);

  const only = gemini(404);
  process.env.GEMINI_IMAGE_MODEL = "my-image-model";
  const refused = await clean(post("/api/clean", photo));
  assert.equal(refused.status, 503);
  assert.equal(only[0].body.model, "my-image-model");
});

test("a key without image models is said plainly, and a busy one differently", async () => {
  gemini([429, "Quota exceeded, limit: 0"]);
  const free = await clean(post("/api/clean", photo));
  assert.equal(free.status, 503);
  assert.match((await free.json()).error, /isn’t available on this Gemini key/);

  gemini([429, "Quota exceeded, limit: 10"]);
  assert.match((await (await clean(post("/api/clean", photo))).json()).error, /busy/);

  gemini({ steps: [{ type: "model_output", content: [{ type: "text", text: "I can’t" }] }] });
  assert.equal((await clean(post("/api/clean", photo))).status, 502);
});

test("cleaning refuses other sites, other files and large ones, and never fakes a result", async () => {
  const sent = gemini();
  assert.equal((await clean(post("/api/clean", photo, "http://elsewhere"))).status, 403);
  assert.equal((await clean(post("/api/clean", { ...photo, mimeType: "image/svg+xml" }))).status, 400);
  assert.equal((await clean(post("/api/clean", { ...photo, imageBase64: "x".repeat(8_000_001) }))).status, 413);
  assert.equal((await clean(post("/api/clean", {}))).status, 400);
  assert.equal(sent.length, 0);

  delete process.env.GEMINI_API_KEY;
  assert.equal((await clean(post("/api/clean", photo))).status, 503);
});

test("cleaning has a daily cap of its own", async () => {
  const db = new DatabaseSync(":memory:");
  bind({ DB: d1(db) });
  process.env.HOME_DAILY_CLEANS = "1";
  const sent = gemini(picture);
  assert.equal((await clean(post("/api/clean", photo))).status, 200);
  const over = await clean(post("/api/clean", photo));
  assert.equal(over.status, 429);
  assert.match((await over.json()).error, /photo cleaning limit/);
  assert.equal(sent.length, 1);
  const rows = db.prepare("SELECT scope FROM gemini_usage").all() as { scope: string }[];
  assert.deepEqual(rows.map((r) => r.scope), ["clean:home:me@example.com"]);
});

const record = (patch: Partial<HouseRecord>): HouseRecord => ({
  id: "r",
  kind: "place",
  name: "Drawer",
  room: "Kitchen",
  location: "Under the sink",
  items: [],
  ...patch,
});
const house = [
  record({ name: "Documents drawer", items: [{ id: "i", name: "Passports" }], issues: [{ title: "Damp patch", urgency: "monitor" }] }),
  record({ kind: "utility", name: "Stopcock" }),
  record({ kind: "appliance", name: "Boiler", brand: "Worcester", model: "30i" }),
];

test("cleaning is told what to keep in a room", () => {
  const room = newRoom("kitchen", [newShot("a")]);
  assert.deepEqual(roomFacts(room, house), { room: "kitchen", keep: ["Stopcock", "Boiler"], defects: ["Damp patch"] });
  // Records keep the usual name of a room.
  assert.deepEqual(roomFacts(newRoom("Back kitchen", [newShot("b")]), house).keep, ["Stopcock", "Boiler"]);
});

test("a listing is written from rooms and appliances, never from drawers or stopcocks", async () => {
  const facts = listingFacts("airbnb", ["Kitchen", "Bedroom"], house, "1 double bed");
  assert.deepEqual(facts.appliances, [{ name: "Boiler", room: "Kitchen", model: "Worcester 30i" }]);

  const sent = gemini({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ title: "Bright flat", description: "A kitchen.", amenities: ["Boiler"], sleeping: ["Bedroom: double bed"] }) }] } }],
  });
  const res = await listing(post("/api/listing", facts));
  assert.equal((await res.json()).title, "Bright flat");
  const prompt = sent[0].body.contents[0].parts[0].text;
  assert.match(prompt, /Airbnb/);
  assert.match(prompt, /1 double bed/);
  assert.doesNotMatch(prompt, /Passports|Stopcock|Documents drawer|Under the sink/);
});

test("without a key the listing is plainly a sample; with no rooms there is none", async () => {
  const res = await listing(post("/api/listing", { purpose: "sale", rooms: ["Bedroom"] }));
  const body = await res.json();
  assert.equal(body.demo, true);
  assert.deepEqual(body.sleeping, ["Bedroom"]);
  assert.equal((await listing(post("/api/listing", { rooms: [] }))).status, 400);
});

test("the disclosure says what was done to the photos", () => {
  assert.equal(disclosure(false, false), "");
  assert.match(disclosure(true, false), /^Photos are AI-staged/);
  assert.doesNotMatch(disclosure(true, false), /styling/);
  assert.match(disclosure(true, true), /styling/);
});

const frame = (score: number, at: number) => ({ url: `${score}@${at}`, score, at });
const urls = (rooms: FilmedRoom[]) => rooms.map((r) => [r.name, r.frames.map((f) => f.url)]);

test("a room keeps its sharpest stills, taken apart in time", () => {
  let rooms: FilmedRoom[] = [];
  rooms = offer(rooms, "Kitchen", frame(5, 0));
  rooms = offer(rooms, "Kitchen", frame(9, 1000)); // the same view, sharper
  rooms = offer(rooms, "Kitchen", frame(2, 2000)); // the same view, blurred
  assert.deepEqual(urls(rooms), [["Kitchen", ["9@1000"]]]);
  for (let i = 1; i <= MAX_FRAMES; i++) rooms = offer(rooms, "Kitchen", frame(i, i * 10_000));
  assert.deepEqual(urls(rooms), [["Kitchen", ["9@1000", "4@40000", "3@30000", "2@20000"]]]);
});

test("the shutter keeps a view whatever its score, and starts a room when none is named", () => {
  let rooms: FilmedRoom[] = offer([], "", frame(9, 0));
  const first = pin(rooms, "", frame(0, 5000));
  assert.equal(first.name, "Room 1");
  const second = pin(first.rooms, "", frame(0, 9000));
  assert.equal(second.name, "Room 2");
  assert.deepEqual(filmedRooms(second.rooms).map((r) => r.name), ["Room 1", "Room 2"]);

  rooms = pin(offer([], "Hall", frame(9, 0)), "Hall", frame(1, 5000)).rooms;
  assert.deepEqual(urls(rooms), [["Hall", ["1@5000", "9@0"]]]);
});

test("what was filmed before any name belongs to the first room named", () => {
  const unnamed = offer([], "", frame(3, 0));
  assert.deepEqual(urls(nameRoom(unnamed, "Kitchen")), [["Kitchen", ["3@0"]]]);
  // A tour with nothing said is still a room.
  assert.deepEqual(filmedRooms(unnamed).map((r) => r.name), ["Room 1"]);
});

test("saying which room is filmed can be taken back", () => {
  const start = (id: string, room: string) => ({ id, name: "start_room", args: { room } });
  const first = runCalls(newLog(), [start("1", "the kitchen")]);
  assert.equal(first.log.room, "Kitchen");
  assert.match(first.reply, /"filming"/);
  const second = runCalls(first.log, [start("2", "Bedroom")]).log;
  assert.equal(cancelCalls(second, ["2"]).room, "Kitchen");
  assert.equal(runCalls(newLog(), [start("3", "")]).log.room, "");
  assert.equal(runCalls(first.log, [start("5", "my second bedroom")]).log.room, "Second bedroom");
  const saved = runCalls(newLog(), [{ id: "4", name: "save_item", args: { name: "Boiler", room: "Garage" } }]);
  assert.equal(saved.log.room, "Garage");
});

test("filming a room again retakes it, and the example makes way", () => {
  const kitchen = newRoom("Kitchen", [newShot("a")]);
  let shoot = addRooms(exampleShoot(), [kitchen, newRoom("Room 1", [newShot("b")])]);
  assert.equal(shoot.example, false);
  assert.deepEqual(shoot.rooms.map((r) => r.name), ["Kitchen", "Room 1"]);
  shoot = addRooms(shoot, [newRoom("kitchen", [newShot("c")]), newRoom("Room 1", [newShot("d")])]);
  assert.deepEqual(shoot.rooms.map((r) => r.name), ["Kitchen", "Room 1", "Room 2"]);
  assert.equal(shoot.rooms[0].chosen, "c");
  assert.deepEqual(photoIds(shoot.rooms[0]), ["c", "a"]);
});

test("a still that arrives cleaned brings its setting to a room already there", () => {
  const before = addRooms(emptyShoot(), [newRoom("Kitchen", [newShot("a")])]);
  const plain = addRooms(before, [{ ...newRoom("Kitchen", [newShot("b")]), mode: "staged" }]);
  assert.equal(plain.rooms[0].mode, "tidy");
  const cleaned = { ...newShot("c"), cleaned: { "staged:bright": { id: "d" } } };
  const after = addRooms(before, [{ ...newRoom("Kitchen", [cleaned]), mode: "staged" }]);
  assert.equal(after.rooms[0].mode, "staged");
  assert.equal(cleanedOf(after.rooms[0])?.id, "d");
});

test("a cleaned picture stays with the still it was made from", () => {
  let shoot = addRooms(emptyShoot(), [newRoom("Kitchen", [newShot("a"), newShot("b")])]);
  shoot = { ...shoot, rooms: [{ ...shoot.rooms[0], chosen: "b" }] };
  shoot = setCleaned(shoot, "a", "tidy", { id: "a-tidy" });
  assert.equal(cleanedOf(shoot.rooms[0]), undefined);
  assert.deepEqual(cleanedOf({ ...shoot.rooms[0], chosen: "a" }), { id: "a-tidy" });
  assert.equal(cleanedOf({ ...shoot.rooms[0], chosen: "a", mode: "staged" }), undefined);
  assert.deepEqual(photoIds(shoot.rooms[0]), ["a", "a-tidy", "b"]);
  assert.deepEqual(photoIds(exampleShoot().rooms[0]), []);
  assert.deepEqual(moveRoom(exampleShoot(), "ex-room-bedroom", -1).rooms.map((r) => r.name), ["Bedroom", "Kitchen"]);
});

test("the video shows each room's before, wipes to the after and pans across", () => {
  const plan = reelPlan([{ reveal: true }, { reveal: false }]);
  assert.equal(Math.round(reelLength(plan) * 10), 76);
  assert.deepEqual(momentAt(plan, 0), { index: 0, wipe: 0, pan: 0 });
  assert.equal(momentAt(plan, 3).wipe, 1);
  assert.equal(momentAt(plan, 5).index, 1);
  assert.deepEqual(momentAt(plan, 99), { index: 1, wipe: 1, pan: 1 });
  const left = panCrop(1600, 900, 0);
  const right = panCrop(1600, 900, 1);
  assert.ok(right.x > left.x && right.x + right.width <= 1600 && right.y + right.height <= 900);
  assert.ok(Math.abs(left.width / left.height - 9 / 16) < 1e-9);
});

test("a cleaned photo says so inside the file", () => {
  const jfif = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 1, 2, 0xff, 0xd9]);
  const out = tagAiStaged(jfif);
  assert.deepEqual([...out.subarray(0, 10)], [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 1, 2, 0xff, 0xe1]);
  const length = (out[10] << 8) | out[11];
  assert.deepEqual([...out.subarray(10 + length)], [0xff, 0xd9]);
  const text = new TextDecoder().decode(out);
  assert.match(text, /AI-staged/);
  assert.match(text, /compositeWithTrainedAlgorithmicMedia/);
  const png = new Uint8Array([0x89, 0x50]);
  assert.deepEqual(tagAiStaged(png), png);
  assert.equal(fileName(2, "Living room", "AI-staged"), "02-living-room-ai-staged.jpg");
});

const change = { imageBase64: "room", mimeType: "image/jpeg", room: "Living room", request: "Add a grey sofa" };
const sofa = { imageBase64: "sofa", mimeType: "image/jpeg" };
const searched = {
  steps: [
    { type: "google_search_call" },
    { type: "google_search_result", result: [{ search_suggestions: "<div>grey sofa</div>" }] },
    {
      type: "model_output",
      content: [
        { type: "text", text: "Here", annotations: [{ type: "url_citation", url: "https://shop.example/sofa", title: "shop.example" }] },
        { type: "image", data: "new", mime_type: "image/jpeg" },
      ],
    },
  ],
};

test("a named change is drawn with Google Search, and what it found comes back", async () => {
  const sent = gemini(searched);
  const res = await remodel(post("/api/remodel", change));
  assert.deepEqual(await res.json(), {
    imageBase64: "new",
    mimeType: "image/jpeg",
    model: "gemini-nano-banana-3",
    found: { suggestions: "<div>grey sofa</div>", sources: [{ url: "https://shop.example/sofa", title: "shop.example" }] },
  });
  const { body } = sent[0];
  assert.equal(body.store, false);
  assert.deepEqual(body.tools, [{ type: "google_search", search_types: ["web_search", "image_search"] }]);
  assert.match(body.input[0].text, /"Add a grey sofa"/);
  assert.match(body.input[0].text, /Change nothing else/);
});

test("pictures of the exact item are sent, with the room last and its shape kept, and no search", async () => {
  const sent = gemini(picture);
  const res = await remodel(post("/api/remodel", { ...change, items: [sofa], aspectRatio: "16:9" }));
  assert.equal(res.status, 200);
  const { body } = sent[0];
  assert.deepEqual(
    body.input.slice(1).map((p: { text?: string; data?: string }) => p.data ?? p.text),
    ["Item to use:", "sofa", "Photograph to edit:", "room"]
  );
  assert.match(body.input[0].text, /exact item/);
  assert.equal(body.response_format.aspect_ratio, "16:9");
  assert.equal(body.tools, undefined);
});

test("a key that won't search still draws the change", async () => {
  const sent = gemini(400, picture);
  assert.equal((await remodel(post("/api/remodel", change))).status, 200);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].body.tools, undefined);
  assert.equal(sent[1].body.model, sent[0].body.model);
});

test("remodelling refuses other sites, bad input, and shares the cleaning cap", async () => {
  const db = new DatabaseSync(":memory:");
  bind({ DB: d1(db) });
  process.env.HOME_DAILY_CLEANS = "1";
  const sent = gemini(picture);
  assert.equal((await remodel(post("/api/remodel", change, "http://elsewhere"))).status, 403);
  assert.equal((await remodel(post("/api/remodel", { ...change, request: "  " }))).status, 400);
  assert.equal((await remodel(post("/api/remodel", { ...change, items: [sofa, sofa, sofa, sofa] }))).status, 400);
  assert.equal((await remodel(post("/api/remodel", { ...change, items: [{ ...sofa, mimeType: "text/html" }] }))).status, 400);
  assert.equal(
    (await remodel(post("/api/remodel", { ...change, items: [{ ...sofa, imageBase64: "x".repeat(2_000_001) }] }))).status,
    413
  );
  assert.equal(sent.length, 0);
  assert.equal((await remodel(post("/api/remodel", change))).status, 200);
  assert.equal((await clean(post("/api/clean", photo))).status, 429);
});

test("changes build on each other, can be taken back, and are deleted with the room", () => {
  let shoot = addRooms(emptyShoot(), [newRoom("Lounge", [newShot("a")])]);
  shoot = setCleaned(shoot, "a", "tidy", { id: "tidy" });
  assert.equal(designBase(shoot.rooms[0]).id, "tidy");
  shoot = addDesign(shoot, "a", { id: "one", request: "sofa" });
  shoot = addDesign(shoot, "a", { id: "two", request: "paint" });
  assert.equal(designBase(shoot.rooms[0]).id, "two");
  assert.equal(designBase(withoutLastDesign(shoot.rooms[0])).id, "one");
  assert.equal(cleanedOf(shoot.rooms[0])?.id, "tidy"); // the packs still get the room as it is
  assert.deepEqual(photoIds(shoot.rooms[0]), ["a", "tidy", "one", "two"]);
  assert.equal(designBase(undoDesign(undoDesign(shoot, "a"), "a").rooms[0]).id, "tidy");
});

test("a photo's shape is matched to one Gemini can be asked for", () => {
  assert.equal(closestRatio(4032, 3024), "4:3");
  assert.equal(closestRatio(1080, 1920), "9:16");
  assert.equal(closestRatio(2048, 1152), "16:9");
});
