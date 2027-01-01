import assert from "node:assert/strict";
import { test } from "node:test";
import { fromBase64, readMessage, sharpness, socketUrl, toBase64, toolReply } from "@/lib/live";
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

test("each save_item gets exactly one result back", () => {
  const { calls } = readMessage(toolCall(save("1", { name: "Boiler" }), save("2", { name: "Stopcock" }), save("3", {}, "other")));
  const { functionResponses } = JSON.parse(toolReply(calls)).toolResponse;
  assert.deepEqual(
    functionResponses.map((r: { id: string; name: string }) => [r.id, r.name]),
    [["1", "save_item"], ["2", "save_item"], ["3", "other"]]
  );
  assert.deepEqual(functionResponses[0].response, { result: "saved", name: "Boiler" });
  assert.ok(functionResponses[2].response.error);
});

test("document numbers are removed from names and notes, and model numbers stay", () => {
  const [call] = readMessage(
    toolCall(save("1", { name: "Passport 533401372", note: "Number 533401372, top drawer", room: "the study" }))
  ).calls;
  assert.deepEqual(call.thing, { name: "Passport", note: "Number , top drawer", room: "Study" });

  const [washer] = readMessage(toolCall(save("2", { name: "Bosch WAJ28008GB", note: "Greenstar 30i" }))).calls;
  assert.deepEqual(washer.thing, { name: "Bosch WAJ28008GB", note: "Greenstar 30i", room: "" });
});

test("a call with nothing usable in it still makes a card", () => {
  const [call] = readMessage(toolCall(save("1", { name: "533401372", room: 4 }))).calls;
  assert.deepEqual(call.thing, { name: "New item", note: "", room: "" });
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
