// Sends the test photos to a running Housemate and scores what comes back.
// Usage: node eval/run.mjs <base-url> [--max=1280] [--quality=0.85] [--out=file.json]
// --max/--quality resize the photos first, as the browser would before upload.
// The server needs a Gemini key; GEMINI_MODEL on the server picks the model.
import { readFile, writeFile } from "node:fs/promises";

const [base, ...flags] = process.argv.slice(2);
if (!base) {
  console.error("Usage: node eval/run.mjs <base-url> [--max=1280] [--quality=0.85] [--out=file.json]");
  process.exit(2);
}
const flag = (name) => flags.find((f) => f.startsWith(`--${name}=`))?.split("=")[1];
const expected = JSON.parse(await readFile(new URL("./expected.json", import.meta.url), "utf8"));

let browser, page;
async function load(name) {
  const data = (await readFile(new URL(`./photos/${name}.jpg`, import.meta.url))).toString("base64");
  if (!flag("max")) return data;
  if (!page) {
    const { chromium } = await import("@playwright/test");
    browser = await chromium.launch();
    page = await browser.newPage();
  }
  return page.evaluate(
    async ([data, max, quality]) => {
      const img = new Image();
      img.src = `data:image/jpeg;base64,${data}`;
      await img.decode();
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", quality).split(",")[1];
    },
    [data, Number(flag("max")), Number(flag("quality") ?? 0.9)]
  );
}

const results = {};
let found = 0, wanted = 0, invented = 0, failed = 0;
for (const [name, want] of Object.entries(expected)) {
  const imageBase64 = await load(name);
  const started = Date.now();
  const res = await fetch(new URL("/api/analyse", base), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageBase64, mimeType: "image/jpeg", room: "", note: "" }),
  });
  const body = await res.json().catch(() => ({}));
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  results[name] = body;
  if (!res.ok || body.demo !== false) {
    failed++;
    console.log(`${name}: FAILED (${res.status}${body.demo ? ", demo response: no Gemini key" : ""}) ${body.error ?? ""}`);
    continue;
  }
  const all = JSON.stringify(body);
  const has = (pattern) => new RegExp(pattern, "i").test(all);
  const checks = [
    ["kind", body.kind === want.kind],
    ...(want.brand ? [["brand", (body.brand ?? "").toLowerCase().includes(want.brand)]] : []),
    ...(want.model ? [["model", `${body.brand ?? ""} ${body.model ?? ""}`.toLowerCase().includes(want.model)]] : []),
    ...(want.minItems ? [[`items>=${want.minItems}`, body.items.length >= want.minItems]] : []),
    ...want.facts.map((f) => [f, has(f)]),
  ];
  const leaks = want.forbidden.filter(has);
  if (want.model === "" && body.model) leaks.push(`invented model "${body.model}"`);
  const ok = checks.filter(([, pass]) => pass).length;
  found += ok;
  wanted += checks.length;
  invented += leaks.length;
  const missed = checks.filter(([, pass]) => !pass).map(([label]) => label);
  console.log(
    `${name}: ${ok}/${checks.length} in ${seconds}s, ${body.items.length} items, ${body.readings?.length ?? 0} readings, ${body.details?.length ?? 0} details` +
      (missed.length ? `\n  missed: ${missed.join(", ")}` : "") +
      (leaks.length ? `\n  SHOULD NOT BE THERE: ${leaks.join(", ")}` : "")
  );
}
await browser?.close();

// One real web lookup. It needs Search on the key, so it reports and never fails the run.
{
  const res = await fetch(new URL("/api/lookup", base), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Combi boiler", brand: "Worcester Bosch", model: "Greenstar 30i", facts: ["Error code: EA"] }),
  });
  const body = await res.json().catch(() => ({}));
  console.log(
    res.ok
      ? `\nlookup: ${body.searched ? "searched the web" : "did NOT search"}, ${body.sources.length} sources, suggestions ${body.suggestions ? "present" : "missing"}\n${body.text}`
      : `\nlookup: FAILED (${res.status}) ${body.error ?? ""}`
  );
}
console.log(`\nTotal: ${found}/${wanted} checks, ${invented} unwanted, ${failed} failed calls`);
if (flag("out")) await writeFile(flag("out"), JSON.stringify(results, null, 2));
if (failed) process.exitCode = 1;
