// Says "this is the boiler" to real Gemini, with a photo of one, as the tour does.
// It gets its token from a running Housemate (which needs a Gemini key) and needs espeak-ng.
// Usage: node --import tsx eval/live.mjs <base-url>
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { audioMessage, INPUT_RATE, readMessage, setupMessage, socketUrl, toBase64, toolReply, videoMessage } from "../lib/live.ts";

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

const clip = speak("This is the boiler.");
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
let replies = 0; // spoken stretches, split by tool calls and ends of turns
let speaking = false;
let caption = "";
let problem = "";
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
  const limit = setTimeout(() => finish("Gemini did not finish within 60 seconds."), 60_000);

  ws.onopen = () => ws.send(setupMessage(session.model));
  ws.onclose = ({ code, reason }) => finish(`The socket closed early: ${code} ${reason}`);
  ws.onmessage = ({ data }) => {
    const message = readMessage(typeof data === "string" ? data : new TextDecoder().decode(data));
    if (message.ready) {
      console.log("Setup accepted");
      // Like a phone: a frame every second, and sound all the time, silent around the words.
      let tick = 0;
      timer = setInterval(() => {
        if (tick % 10 === 0) ws.send(videoMessage(photo));
        const chunk = new Uint8Array(CHUNK);
        const from = (tick - 10) * CHUNK;
        if (from >= 0) chunk.set(clip.subarray(from, from + CHUNK));
        ws.send(audioMessage(toBase64(chunk)));
        tick++;
      }, 100);
    }
    if (message.audio.length) {
      if (!speaking) replies++;
      speaking = true;
      clearTimeout(quiet);
    }
    caption += message.caption;
    if (message.calls.length) {
      calls.push(...message.calls);
      speaking = false;
      clearTimeout(quiet);
      ws.send(toolReply(message.calls));
    }
    if (message.turnComplete) {
      speaking = false;
      // Give a second reply the chance to turn up.
      if (calls.length) quiet = setTimeout(finish, 8000);
    }
  };
});

console.log(`Calls: ${JSON.stringify(calls.map(({ name, thing }) => ({ name, ...thing })))}`);
console.log(`Spoken replies: ${replies}. Said: ${caption || "(nothing)"}`);
const failures = [
  problem,
  !(calls.length === 1 && /boiler/i.test(calls[0].thing?.name ?? "")) && "Expected one save_item call for the boiler.",
  replies !== 1 && "Expected exactly one spoken reply.",
].filter(Boolean);
for (const failure of failures) console.error(`FAILED: ${failure}`);
console.log(failures.length ? "Live check failed" : "Live check passed");
process.exitCode = failures.length ? 1 : 0;
