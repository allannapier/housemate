// Which image models does the key have, how long do they take, and what do they do to a
// messy room? The room is made up by the model itself, so no real home is involved.
// Usage: node --import tsx eval/clean.mjs [out-dir] [photo.jpg]   (needs GEMINI_API_KEY)
// Each model tried costs one or two pictures.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cleaningPrompt } from "../lib/cleaning.ts";
import { remodelPrompt } from "../lib/remodelling.ts";
import { geminiImage, geminiImageModels } from "../lib/gemini.ts";

const [out = "eval/out", own] = process.argv.slice(2);
const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.error("Set GEMINI_API_KEY");
  process.exit(2);
}
await mkdir(out, { recursive: true });
const report = [];
const say = (line) => (report.push(line), console.log(line));
const finish = async (code) => {
  await writeFile(join(out, "report.md"), report.join("\n\n"));
  process.exitCode = code;
};

const api = "https://generativelanguage.googleapis.com/v1beta";
const listed = await fetch(`${api}/models?pageSize=1000`, { headers: { "x-goog-api-key": key } }).then((r) => r.json());
const available = (listed.models ?? []).map((m) => m.name.replace("models/", "")).filter((n) => /image|banana/.test(n));
say(`Image models listed for this key: ${available.join(", ") || "none"}`);

const MESSY =
  "A realistic, unflattering phone photograph of a very messy kitchen in an ordinary British terraced house: " +
  "washing up piled in the sink, food packaging and post on the worktops, a full bin bag and laundry on the floor, " +
  "cables, a cupboard door left open, dim uneven light. One clear crack in the plaster above the window and a damp " +
  "stain in one corner of the ceiling. No people, no readable text.";

async function draw(model) {
  const res = await fetch(`${api}/interactions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key, "Api-Revision": "2026-05-20" },
    body: JSON.stringify({
      model,
      store: false,
      input: MESSY,
      response_format: { type: "image", mime_type: "image/jpeg", aspect_ratio: "4:3", image_size: "2K" },
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
  const parts = (await res.json()).steps?.filter((s) => s.type === "model_output").flatMap((s) => s.content ?? []);
  const data = parts?.find((c) => c.type === "image")?.data;
  if (!data) throw new Error("no picture");
  return data;
}

// What the app tries, before GEMINI_IMAGE_MODEL is changed below.
const chain = geminiImageModels();

let messy = own ? (await readFile(own)).toString("base64") : "";
for (const model of chain) {
  if (messy) break;
  try {
    messy = await draw(model);
    say(`Test room drawn by ${model}`);
  } catch (err) {
    say(`Couldn't draw the test room with ${model}: ${err.message}`);
  }
}

if (!messy) {
  say("No picture to clean, so nothing else was tried.");
  await finish(1);
} else {
  await writeFile(join(out, "messy.jpg"), Buffer.from(messy, "base64"));
  const worked = [];
  for (const model of [...new Set([...chain, "gemini-3.1-flash-lite-image", "gemini-3-pro-image"])]) {
    process.env.GEMINI_IMAGE_MODEL = model;
    for (const mode of ["tidy", "staged"]) {
      const prompt = cleaningPrompt({
        room: "Kitchen",
        mode,
        style: "scandi",
        keep: [],
        defects: ["Crack above the window", "Damp stain"],
      });
      const from = Date.now();
      try {
        const picture = await geminiImage(prompt, { data: messy, mimeType: "image/jpeg" });
        await writeFile(join(out, `${model}-${mode}.jpg`), Buffer.from(picture.data, "base64"));
        say(`${model} ${mode}: ${((Date.now() - from) / 1000).toFixed(1)}s`);
        worked.push(model);
      } catch (err) {
        say(`${model} ${mode}: FAILED ${err.message.slice(0, 300)}`);
        break;
      }
    }
  }
  // A remodel of the same room, naming a product the model has to look up.
  delete process.env.GEMINI_IMAGE_MODEL;
  const request = "Add an IKEA KALLAX white shelf unit against the wall";
  try {
    const out_ = await geminiImage(
      remodelPrompt({ room: "Kitchen", request, items: 0 }),
      { data: messy, mimeType: "image/jpeg" },
      { search: true }
    );
    await writeFile(join(out, "remodel.jpg"), Buffer.from(out_.data, "base64"));
    say(`Remodel by ${out_.model}: ${out_.found ? `searched, ${out_.found.sources.length} sources` : "no search results came back"}`);
  } catch (err) {
    say(`Remodel: FAILED ${err.message.slice(0, 300)}`);
  }
  // Only the app's own chain counts.
  await finish(chain.some((model) => worked.includes(model)) ? 0 : 1);
}
