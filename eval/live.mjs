// Says "this is the boiler", then "no, that's in the garage", then "remove the clutter from the
// table", to real Gemini, with a photo of a boiler, as the tour does.
// It gets its token from a running Housemate (which needs a Gemini key) and needs espeak-ng.
// Usage: node --import tsx eval/live.mjs <base-url>
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { audioMessage, INPUT_RATE, newLog, readMessage, runCalls, setupMessage, socketUrl, toBase64, videoMessage } from "../lib/live.ts";

const [base] = process.argv.slice(2);
if (!base) {
  console.error("Usage: node --import tsx eval/live.mjs <base-url>");
  process.exit(2);
}

/** The spoken words as 16-bit mono PCM at the rate the tour sends. */
function speak(words) {
  const wav = execFileSync("espeak-ng", ["-v", "en-gb", "-s", "140", "--stdout", words]);
  const rate = wav.readUInt32LE(24);
  const start = wav.indexOf("data") + 8;
  const sample = (i) => wav.readInt16LE(start + 2 * i);
  const count = Math.floor((wav.length - start) / 2);
  const out = new Int16Array(Math.floor(((count - 1) * INPUT_RATE) / rate));
  for (let i = 0; i < out.length; i++) {
    const at = (i * rate) / INPUT_RATE;
    const left = Math.floor(at);
    out[i] = sample(left) + (sample(left + 1) - sample(left)) * (at - left);
  }
  return new Uint8Array(out.buffer);
}

const SAID = ["This is the boiler.", "No, that's in the garage.", "Remove the clutter from the table."];
const clips = SAID.map(speak);
const photo = (await readFile(new URL("./photos/boiler-front.jpg", import.meta.url))).toString("base64");

const res = await fetch(new URL("/api/tour/token", base), { method: "POST", headers: { Origin: new URL(base).origin } });
const session = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`No token: ${res.status} ${session.error ?? ""}`);
  process.exit(1);
}
console.log(`Token for ${session.model}`);

const CHUNK = INPUT_RATE / 5; // a tenth of a second of 16-bit audio, in bytes
const calls = [];
const replies = SAID.map(() => 0); // spoken stretches for each thing said, split by tool calls and ends of turns
let said = 0; // which of SAID is being answered
let speaking = false;
let caption = "";
let problem = "";
let log = newLog();
let clean;
let timer, quiet;

await new Promise((done) => {
  const ws = new WebSocket(socketUrl(session.token));
  ws.binaryType = "arraybuffer";
  const finish = (why = "") => {
    problem ||= why;
    clearInterval(timer);
    clearTimeout(quiet);
    clearTimeout(limit);
    ws.onclose = null;
    ws.close();
    done();
  };
  const limit = setTimeout(() => finish("Gemini did not finish within 90 seconds."), 90_000);

  let tick = 0;
  let from = 10; // the tick at which the clip starts
  const answered = () => {
    if (said === SAID.length - 1) return finish();
    said++;
    from = tick + 10;
  };

  ws.onopen = () => ws.send(setupMessage(session.model));
  ws.onclose = ({ code, reason }) => finish(`The socket closed early: ${code} ${reason}`);
  ws.onmessage = ({ data }) => {
    const message = readMessage(typeof data === "string" ? data : new TextDecoder().decode(data));
    if (message.ready) {
      console.log("Setup accepted");
      // Like a phone: a frame every second, and sound all the time, silent around the words.
      timer = setInterval(() => {
        if (tick % 10 === 0) ws.send(videoMessage(photo));
        const chunk = new Uint8Array(CHUNK);
        const at = (tick - from) * CHUNK;
        if (at >= 0) chunk.set(clips[said].subarray(at, at + CHUNK));
        ws.send(audioMessage(toBase64(chunk)));
        tick++;
      }, 100);
    }
    if (message.audio.length) {
      if (!speaking) replies[said]++;
      speaking = true;
      clearTimeout(quiet);
    }
    caption += message.caption;
    if (message.calls.length) {
      calls.push(...message.calls.map((call) => ({ ...call, said })));
      speaking = false;
      clearTimeout(quiet);
      const done = runCalls(log, message.calls, undefined, `data:image/jpeg;base64,${photo}`);
      log = done.log;
      clean ??= done.clean;
      ws.send(done.reply);
    }
    if (message.turnComplete) {
      speaking = false;
      // Give a second reply the chance to turn up.
      clearTimeout(quiet);
      if (calls.some((call) => call.said === said)) quiet = setTimeout(answered, 8000);
    }
  };
});

console.log(`Calls: ${JSON.stringify(calls.map(({ name, args }) => ({ call: name, ...args })))}`);
console.log(`Saved: ${JSON.stringify(log.things)}`);
console.log(`Spoken replies: ${replies.join(", ")}. Said: ${caption || "(nothing)"}`);
const [boiler] = log.things;
const failures = [
  problem,
  calls.map((c) => c.name).join() !== "save_item,update_item,clean_photo" &&
    "Expected one save_item call, then one update_item, then one clean_photo.",
  !/table/i.test(clean?.request ?? "") && "Expected the photo to be cleaned to be asked for, naming the table.",
  !(log.things.length === 1 && /boiler/i.test(boiler.name)) && "Expected one saved thing, the boiler.",
  boiler?.room !== "Garage" && "Expected the boiler to be moved to the garage.",
  replies.some((count) => count !== 1) && "Expected exactly one spoken reply to each thing said.",
].filter(Boolean);
for (const failure of failures) console.error(`FAILED: ${failure}`);
console.log(failures.length ? "Live check failed" : "Live check passed");
process.exitCode = failures.length ? 1 : 0;
