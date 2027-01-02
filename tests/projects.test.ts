import assert from "node:assert/strict";
import { test } from "node:test";
import { exampleProject } from "@/lib/example";
import { fileName, tagAiMade } from "@/lib/exportImage";
import { fromBase64, readMessage, runCalls, socketUrl, toBase64 } from "@/lib/live";
import { findLink } from "@/lib/productLink";
import {
  addVersion,
  closestRatio,
  countLabel,
  fromShoot,
  itemsIn,
  newProject,
  orphans,
  photoIds,
  removeVersion,
  retried,
  shortName,
  shownPicture,
  type Version,
} from "@/lib/projects";
import { momentAt, panCrop, reelLength, reelPlan } from "@/lib/reel";
import { PREVIEW_HOST } from "../next.config.mjs";

const version = (id: string, from: string, ...items: string[]): Version => ({
  id,
  from,
  name: id,
  request: `do ${id}`,
  items: items.map((name) => ({ name, picture: { id: `${name}-picture` } })),
});
const names = (project: ReturnType<typeof newProject>, id: string) => itemsIn(project, id).map((i) => i.name);

/** Walls, then a sofa, then a floor. */
const three = () =>
  [version("v1", "", "paint"), version("v2", "v1", "sofa"), version("v3", "v2", "floor")].reduce(
    addVersion,
    newProject({ id: "photo" }, "Living room")
  );

test("changes build on the version they were made to, and each lists what is in it", () => {
  let project = three();
  assert.equal(project.shown, "v3");
  assert.equal(countLabel(project), "3 versions");
  assert.deepEqual(names(project, "v3"), ["paint", "sofa", "floor"]);
  assert.deepEqual(names(project, "v1"), ["paint"]);

  // A change to an older version goes alongside, and nothing is lost.
  project = addVersion(project, version("v4", "v1", "rug"));
  assert.deepEqual(names(project, "v4"), ["paint", "rug"]);
  assert.deepEqual(names(project, "v3"), ["paint", "sofa", "floor"]);

  // A replaced item leaves the list.
  project = addVersion(project, { ...version("v5", "v3", "leather sofa"), gone: ["Sofa"] });
  assert.deepEqual(names(project, "v5"), ["paint", "floor", "leather sofa"]);
});

test("undo goes back a version; later ones keep their items", () => {
  const project = three();
  const undone = removeVersion(project, "v3");
  assert.equal(undone.shown, "v2");
  assert.deepEqual(orphans(project, undone), ["v3", "floor-picture"]);

  const middle = removeVersion(project, "v2");
  assert.equal(middle.shown, "v3");
  assert.deepEqual(names(middle, "v3"), ["paint", "sofa", "floor"]);
  assert.deepEqual(orphans(project, middle), ["v2"]);

  const empty = [1, 2, 3].reduce((p) => removeVersion(p, p.shown), project);
  assert.deepEqual(shownPicture(empty), { id: "photo" });
  assert.equal(countLabel(empty), "No changes yet");
});

test("another go replaces a change, unless something was built on it", () => {
  const project = three();
  const again = retried(project, "v3", version("v3b", "v2", "floor"));
  assert.deepEqual(again.versions.map((v) => v.id), ["v1", "v2", "v3b"]);
  assert.equal(again.shown, "v3b");
  const alongside = retried(project, "v2", version("v2b", "v1", "sofa"));
  assert.deepEqual(alongside.versions.map((v) => v.id), ["v1", "v2", "v3", "v2b"]);
});

test("deleting a project takes its stored pictures and no drawings", () => {
  assert.deepEqual(photoIds(three()), ["photo", "v1", "v2", "v3", "paint-picture", "sofa-picture", "floor-picture"]);
  assert.deepEqual(photoIds(exampleProject()), []);
  assert.deepEqual(itemsIn(exampleProject(), "ex-oak").map((i) => i.name), [
    "Soft sage wall paint",
    "Marlow corner sofa",
    "Light oak floor",
  ]);
});

test("rooms kept before projects carry over with their designs", () => {
  const product = { id: "p", title: "Velvet sofa", image: "i", shop: "s.example", url: "u" };
  const [kitchen, hall] = fromShoot({
    rooms: [
      {
        id: "r1",
        name: "Kitchen",
        chosen: "b",
        mode: "tidy",
        style: "bright",
        shots: [
          { id: "a", cleaned: {} },
          {
            id: "b",
            cleaned: { tidy: { id: "b-tidy" } },
            designs: [
              { id: "d1", request: "Paint the walls sage green please" },
              { id: "d2", request: "Add the sofa", product },
            ],
          },
        ],
      },
      { id: "r2", name: "Hall", chosen: "c", mode: "staged", style: "cosy", shots: [{ id: "c", cleaned: {} }] },
    ],
  });
  assert.equal(kitchen.name, "Kitchen");
  assert.deepEqual(kitchen.photo, { id: "b-tidy", url: undefined });
  assert.deepEqual(kitchen.versions.map((v) => [v.id, v.from, v.name]), [
    ["d1", "", "Paint the walls sage"],
    ["d2", "d1", "Velvet sofa"],
  ]);
  assert.equal(kitchen.shown, "d2");
  assert.deepEqual(itemsIn(kitchen, "d2")[1].product, product);
  assert.deepEqual([hall.photo.id, hall.versions, hall.shown], ["c", [], ""]);
  assert.deepEqual(fromShoot(null), []);
  assert.deepEqual(fromShoot({ example: true, rooms: [] }), []);
});

test("names, shapes and links", () => {
  assert.equal(shortName("lay light oak flooring in here."), "Lay light oak flooring");
  assert.equal(shortName("  "), "Change");
  assert.equal(closestRatio(4000, 3000), "4:3");
  assert.equal(closestRatio(1170, 2532), "9:16");
  assert.deepEqual(findLink("this one: ikea.com/gb/sofa."), { text: "ikea.com/gb/sofa", url: "https://ikea.com/gb/sofa" });
});

test("talking: one change from what is asked at once, and none without a camera or words", () => {
  const call = (id: string, args: Record<string, unknown>) => ({ id, name: "remodel_photo", args });
  const both = runCalls(
    [call("1", { request: "Paint the door navy", subject: "Front of house", same: true }), call("2", { request: "White walls" })],
    true
  );
  assert.deepEqual(both.ask, { request: "Paint the door navy; White walls", subject: "Front of house", same: true });
  assert.equal(JSON.parse(both.reply).toolResponse.functionResponses.length, 2);

  for (const { ask, reply } of [runCalls([call("1", { request: "Navy door" })], false), runCalls([call("1", {})], true)]) {
    assert.equal(ask, undefined);
    assert.ok(JSON.parse(reply).toolResponse.functionResponses[0].response.error);
  }
  assert.match(runCalls([{ id: "1", name: "save_item", args: {} }], true).reply, /no such function/);
});

test("what was said and the turn signals are read, and audio survives base64", () => {
  const heard = readMessage(
    JSON.stringify({ serverContent: { inputTranscription: { text: "Make the door navy" }, turnComplete: true } })
  );
  assert.deepEqual([heard.heard, heard.turnComplete, heard.ready], ["Make the door navy", true, false]);
  const bytes = new Uint8Array(70_000).map((_, i) => i % 251);
  assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
  assert.match(socketUrl("auth_tokens/a b"), /access_token=auth_tokens%2Fa%20b$/);
});

test("the video shows the before, wipes to the design and pans across", () => {
  const plan = reelPlan([{ reveal: true }]);
  assert.equal(Math.round(reelLength(plan) * 10), 44);
  assert.equal(momentAt(plan, 0).wipe, 0);
  assert.equal(momentAt(plan, 2.5).wipe, 1);
  const left = panCrop(1600, 900, 0);
  const right = panCrop(1600, 900, 1);
  assert.ok(right.x > left.x && right.width < left.width);
});

test("a shared picture says AI made it, inside the file and in its name", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const tagged = new TextDecoder().decode(tagAiMade(jpeg));
  assert.match(tagged, /compositeWithTrainedAlgorithmicMedia/);
  assert.match(tagged, /Design idea/);
  assert.deepEqual(tagAiMade(new Uint8Array([1, 2])), new Uint8Array([1, 2]));
  assert.equal(fileName("Front of house", "design-idea"), "front-of-house-design-idea.jpg");
});

test("only preview addresses are kept out of search engines", () => {
  const preview = new RegExp(`^${PREVIEW_HOST}$`);
  assert.ok(preview.test("abc123-housemate.someone.workers.dev"));
  assert.ok(!preview.test("housemate.someone.workers.dev"));
});
