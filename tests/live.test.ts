import assert from "node:assert/strict";
import { test } from "node:test";
import { exampleHome } from "@/lib/exampleHome";
import { addRecords, tourRecords } from "@/lib/home";
import { cancelCalls, fromBase64, newLog, readMessage, runCalls, sharpness, socketUrl, toBase64, type Log } from "@/lib/live";
import type { Home } from "@/lib/types";
import { PREVIEW_HOST } from "../next.config.mjs";

const save = (id: string, args: object, name = "save_item") => ({ id, name, args });
const toolCall = (...functionCalls: object[]) => JSON.stringify({ toolCall: { functionCalls } });

test("reply audio, captions and turn signals are read", () => {
  const heard = readMessage(
    JSON.stringify({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: "AAAA" } }, { text: "x" }] },
        outputTranscription: { text: "Saved the boiler." },
      },
    })
  );
  assert.deepEqual(heard.audio, ["AAAA"]);
  assert.equal(heard.caption, "Saved the boiler.");
  assert.equal(heard.turnComplete, false);

  assert.equal(readMessage('{"setupComplete":{}}').ready, true);
  assert.equal(readMessage('{"serverContent":{"interrupted":true}}').interrupted, true);
  assert.equal(readMessage('{"serverContent":{"turnComplete":true}}').turnComplete, true);
  assert.equal(readMessage('{"goAway":{"timeLeft":"5s"}}').goAway, true);
  assert.deepEqual(readMessage('{"toolCallCancellation":{"ids":["a"]}}').cancelled, ["a"]);
});

/** Run calls as they arrive from Gemini, and read back the results sent to it. */
function run(log: Log, ...calls: object[]) {
  const done = runCalls(log, readMessage(toolCall(...calls)).calls, "data:still-now");
  return { log: done.log, results: JSON.parse(done.reply).toolResponse.functionResponses };
}
const update = (id: string, args: object) => save(id, args, "update_item");

const stopcock = { name: "Stopcock", kind: "utility", room: "kitchen", location: "Under the sink", note: "Turns clockwise" };

test("each call gets exactly one result back, and each save a number and a still", () => {
  const { log, results } = run(newLog(), save("1", { name: "Boiler", kind: "appliance" }), save("2", stopcock), save("3", {}, "other"));
  assert.deepEqual(
    results.map((r: { id: string; name: string }) => [r.id, r.name]),
    [["1", "save_item"], ["2", "save_item"], ["3", "other"]]
  );
  assert.deepEqual(results[0].response, { result: "saved", number: 1, name: "Boiler" });
  assert.ok(results[2].response.error);
  assert.deepEqual(log.things[1], {
    number: 2,
    still: "data:still-now",
    name: "Stopcock",
    kind: "utility",
    room: "Kitchen",
    location: "Under the sink",
    note: "Turns clockwise",
  });
});

test("a correction changes only what Gemini sends, and keeps the first still", () => {
  const first = runCalls(newLog(), readMessage(toolCall(save("1", stopcock))).calls, "data:first").log;
  const { log, results } = run(first, update("2", { number: 1, room: "the garage", location: "By the door" }));
  assert.deepEqual(log.things, [{ ...first.things[0], room: "Garage", location: "By the door" }]);
  assert.equal(log.things[0].still, "data:first");
  assert.deepEqual(results[0].response, { result: "updated", number: 1, name: "Stopcock", room: "Garage", location: "By the door" });

  const kind = run(log, update("3", { number: 1, kind: "appliance" })).log;
  assert.equal(kind.things[0].kind, "appliance");
});

test("fields that are empty, or emptied by cleaning, keep their old values", () => {
  const first = run(newLog(), save("1", stopcock)).log;
  const after = run(first, update("2", { number: 1, name: "533401372", room: " ", location: "", note: 4, kind: "shed" })).log;
  assert.deepEqual(after.things, first.things);
});

test("a wrong number returns the list, so that Gemini can try again", () => {
  const first = run(newLog(), save("1", stopcock)).log;
  const { log, results } = run(first, update("2", { number: 7, room: "Garage" }));
  assert.deepEqual(log.things, first.things);
  assert.match(results[0].response.error, /no saved thing/);
  assert.deepEqual(results[0].response.saved, [{ number: 1, name: "Stopcock", room: "Kitchen" }]);
});

test("a cancelled save is removed, and its number is not used again", () => {
  const one = run(newLog(), save("1", { name: "Boiler" }), save("2", { name: "Drawer" })).log;
  const cancelled = cancelCalls(one, ["2", "unknown"]);
  assert.deepEqual(cancelled.things.map((t) => t.name), ["Boiler"]);
  assert.deepEqual(run(cancelled, save("3", { name: "Shelf" })).log.things.map((t) => t.number), [1, 3]);
});

test("a cancelled correction puts the old values back", () => {
  const first = run(newLog(), save("1", stopcock)).log;
  const twice = run(first, update("2", { number: 1, room: "Garage" }), update("3", { number: 1, room: "Loft", name: "Tap" })).log;
  assert.deepEqual(cancelCalls(twice, ["2", "3"]).things, first.things);
  assert.equal(cancelCalls(twice, ["3"]).things[0].room, "Garage");
});

test("document numbers are removed from names, places and notes, and model numbers stay", () => {
  const { log } = run(
    newLog(),
    save("1", { name: "Passport 533401372", note: "Number 533401372, top drawer", location: "Desk at SW1A 1AA" }),
    save("2", { name: "Bosch WAJ28008GB", note: "Greenstar 30i", room: "533401372" })
  );
  assert.deepEqual(
    log.things.map(({ name, room, location, note }) => [name, room, location, note]),
    [["Passport", "", "Desk at", "Number , top drawer"], ["Bosch WAJ28008GB", "", "", "Greenstar 30i"]]
  );
});

test("a room we don't know is kept as said, with a capital", () => {
  const { log } = run(newLog(), save("1", { name: "a", room: "conservatory" }), save("2", { name: "b", room: "in the porch" }));
  assert.deepEqual(log.things.map((t) => t.room), ["Conservatory", "Porch"]);
});

test("a call with nothing usable in it still makes a place", () => {
  const { log } = run(newLog(), save("1", { name: "533401372", room: 4, kind: "gadget" }));
  assert.deepEqual(log.things[0], { number: 1, still: "data:still-now", name: "New item", kind: "place", room: "", location: "", note: "" });
});

test("tour things become ordinary cards, with the room standing in for no location", () => {
  const thing = { number: 1, name: " Fuse box ", kind: "utility" as const, room: "under stairs", location: "", note: "" };
  const [card, drawer] = tourRecords([thing, { ...thing, number: 2, kind: "place", location: "Top shelf", note: "Spare keys" }]);
  assert.deepEqual(
    { ...card, id: "", photographed: "" },
    { id: "", kind: "utility", name: "Fuse box", room: "Under stairs", location: "Under stairs", notes: undefined, items: [], photographed: "" }
  );
  assert.equal(drawer.location, "Top shelf");
  assert.equal(drawer.notes, "Spare keys");
  assert.notEqual(card.id, drawer.id);
});

test("saving a tour replaces the example home and its reminders, and keeps a real one", () => {
  const cards = tourRecords([{ number: 1, name: "Boiler", kind: "appliance", room: "", location: "", note: "" }]);
  const example = exampleHome();
  assert.ok(example.reminders.length);
  assert.deepEqual(addRecords(example, cards), { example: false, records: cards, reminders: [] });

  const real: Home = {
    example: false,
    records: [{ id: "old", kind: "place", name: "Drawer", room: "", location: "", items: [] }],
    reminders: [{ id: "r", title: "Smoke alarms", due: "2027-06-01", category: "safety" }],
  };
  const added = addRecords(real, cards);
  assert.deepEqual(added.records, [...cards, ...real.records]);
  assert.deepEqual(added.reminders, real.reminders);

  // With nothing to save, nothing changes: the example stays.
  assert.equal(addRecords(example, []), example);
});

test("a new house-wide reminder replaces the old one of the same name", () => {
  const reminder = { id: "r", title: "Smoke alarms", due: "2027-06-01", category: "safety" as const };
  const home: Home = { example: false, records: [], reminders: [reminder] };
  const cards = tourRecords([{ number: 1, name: "Alarm", kind: "place", room: "", location: "", note: "" }]);
  const newer = { ...reminder, id: "n", title: "smoke alarms" };
  assert.deepEqual(addRecords(home, cards, [newer]).reminders, [newer]);
});

test("audio survives the trip through base64, and the token is escaped in the address", () => {
  const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => i % 256);
  assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
  assert.match(socketUrl("auth_tokens/a b"), /BidiGenerateContentConstrained\?access_token=auth_tokens%2Fa%20b$/);
});

test("a sharp frame scores higher than a blurred one", () => {
  const row = (greys: number[]) => new Uint8ClampedArray(greys.flatMap((g) => [g, g, g, 255]));
  const sharp = row([0, 255, 0, 255, 0, 255, 0, 255]);
  const blurred = row([110, 140, 110, 140, 110, 140, 110, 140]);
  assert.ok(sharpness(sharp, 4) > sharpness(blurred, 4));
});

test("only preview addresses are kept out of search engines", () => {
  const preview = new RegExp(`^${PREVIEW_HOST}$`);
  assert.match("1a2b3c4d-housemate.someone.workers.dev", preview);
  assert.match("cococode-plan-tour-housemate.someone.workers.dev", preview);
  assert.doesNotMatch("housemate.someone.workers.dev", preview);
  assert.doesNotMatch("housemate.example.com", preview);
});

const cleanCall = (id: string, args: object) => save(id, args, "clean_photo");
const cleanWith = (log: Log, view: string | undefined, ...calls: object[]) => {
  const done = runCalls(log, readMessage(toolCall(...calls)).calls, "data:still", view);
  return { ...done, results: JSON.parse(done.reply).toolResponse.functionResponses };
};

test("asking to clean takes the view now, and does not claim it is done", () => {
  const { clean, results, log } = cleanWith(
    { ...newLog(), room: "Kitchen" },
    "data:view",
    cleanCall("1", { request: "Remove the clutter from the table", room: "dining room" })
  );
  assert.deepEqual(clean, { still: "data:view", room: "Kitchen", request: "Remove the clutter from the table", mode: "tidy", style: "bright" });
  assert.match(results[0].response.result, /not ready/);
  assert.equal(log.room, "Kitchen"); // only start_room moves rooms
  assert.deepEqual(log.things, []);
});

test("a room said with the first clean names it, and can be taken back", () => {
  const { clean, log } = cleanWith(newLog(), "data:view", cleanCall("1", { request: "Stage it", mode: "staged", style: "cosy", room: "the lounge" }));
  assert.equal(clean?.room, "Lounge");
  assert.equal(clean?.mode, "staged");
  assert.equal(clean?.style, "cosy");
  assert.equal(log.room, "Lounge");
  assert.equal(cancelCalls(log, ["1"]).room, "");
});

test("one photo is taken however many times it is asked at once, and none without a camera", () => {
  const twice = cleanWith(newLog(), "data:view", cleanCall("1", { request: "Table" }), cleanCall("2", { request: "Floor" }));
  assert.equal(twice.clean?.request, "Table");
  assert.equal(twice.results.length, 2);
  const blind = cleanWith(newLog(), undefined, cleanCall("1", { request: "Table" }));
  assert.equal(blind.clean, undefined);
  assert.ok(blind.results[0].response.error);
});

test("asking on the tour for a change takes the view, and beats a clean asked at once", () => {
  const add = save("2", { request: "Put a grey sofa there" }, "remodel_photo");
  const { clean: job, results } = cleanWith(newLog(), "data:view", cleanCall("1", { request: "tidy" }), add);
  assert.equal(job?.mode, "design");
  assert.equal(job?.request, "Put a grey sofa there");
  assert.match(results[1].response.result, /being drawn/);
  const empty = save("3", {}, "remodel_photo");
  assert.match(cleanWith(newLog(), "data:view", empty).results[0].response.error, /what to change/);
});
