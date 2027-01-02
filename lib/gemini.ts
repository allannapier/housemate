/**
 * Server-side Gemini access. The API key never leaves the server:
 * it is read from GEMINI_API_KEY and only used in route handlers.
 */

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

export function geminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
}

interface GeminiPart {
  text?: string;
  inline_data?: { mime_type: string; data: string };
}

export class GeminiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const endpoint = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

const post = (model: string, key: string, body: object) =>
  fetch(endpoint(model), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });

async function failure(res: Response) {
  const body = await res.text().catch(() => "");
  return new GeminiError(`Gemini API error ${res.status}: ${body.slice(0, 300)}`, res.status);
}

const answerText = (parts?: { text?: string; thought?: boolean }[]) =>
  parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("").trim();

/** On the free tier the newest models have no Search; this one does. */
const FREE_SEARCH_MODEL = "gemini-2.5-flash-lite";

interface GroundingMetadata {
  searchEntryPoint?: { renderedContent?: string };
  groundingChunks?: { web?: { uri?: string; title?: string } }[];
}

/** Ask Gemini with Google Search. The reply is prose, shown to the user exactly as written. */
export async function geminiSearch(parts: GeminiPart[]) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");

  const body = { contents: [{ role: "user", parts }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.2 } };
  const first = process.env.GEMINI_SEARCH_MODEL?.trim() || geminiModel();
  let res = await post(first, key, body);
  if ([400, 403, 404, 429].includes(res.status) && first !== FREE_SEARCH_MODEL) {
    console.warn(`Search failed on ${first}, trying ${FREE_SEARCH_MODEL}:`, (await failure(res)).message);
    res = await post(FREE_SEARCH_MODEL, key, body);
  }
  if (!res.ok) throw await failure(res);

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; groundingMetadata?: GroundingMetadata }[];
  };
  const candidate = data.candidates?.[0];
  const text = answerText(candidate?.content?.parts);
  if (!text) throw new Error("Gemini returned an empty response");
  return { text, grounding: candidate?.groundingMetadata };
}

export function geminiLiveModel(): string {
  return process.env.GEMINI_LIVE_MODEL?.trim() || "gemini-4-live";
}

/**
 * A token the browser can use in place of the key, for one live session with exactly
 * this setup. It must connect within a minute, and stops working after 10.
 */
export async function geminiLiveToken(setup: object): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");

  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      uses: 1,
      expireTime: new Date(Date.now() + 10 * 60_000).toISOString(),
      bidiGenerateContentSetup: setup,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw await failure(res);

  const { name } = (await res.json()) as { name?: string };
  if (!name) throw new Error("Gemini returned no token");
  return name;
}

/**
 * Call Gemini generateContent with structured output and parse the reply.
 * If the model rejects the schema, asks again with the schema in the prompt.
 * Throws on HTTP errors or unparseable output so routes can
 * return a graceful error instead of crashing.
 */
export async function geminiJson<T>(parts: GeminiPart[], schema: object): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");

  const call = (parts: GeminiPart[], config: object) =>
    post(geminiModel(), key, {
      contents: [{ role: "user", parts }],
      generationConfig: { temperature: 0.2, responseMimeType: "application/json", ...config },
    });

  let res = await call(parts, { responseJsonSchema: schema });
  if (res.status === 400) {
    console.warn("Gemini rejected the structured request:", (await res.text().catch(() => "")).slice(0, 300));
    res = await call([...parts, { text: `Return ONLY JSON matching this JSON Schema: ${JSON.stringify(schema)}` }], {});
  }

  if (!res.ok) throw await failure(res);

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  };
  const text = answerText(data.candidates?.[0]?.content?.parts);

  if (!text) throw new Error("Gemini returned an empty response");

  // Tolerate accidental code fences around the JSON.
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(cleaned) as T;
}

/** What to tell the user when a call fails. */
export function geminiFailure(err: unknown, fallback: string): { error: string; status: number } {
  return err instanceof GeminiError && err.status === 429
    ? { error: "Gemini is busy right now. Wait a minute and try again.", status: 429 }
    : { error: fallback, status: 502 };
}

/** Image editing models to try, in order. A key may not have the newest. */
const IMAGE_MODELS = ["gemini-nano-banana-3", "gemini-nano-banana-2.1", "gemini-3.1-flash-image"];

export function geminiImageModels(): string[] {
  const set = process.env.GEMINI_IMAGE_MODEL?.trim();
  return set ? [set] : IMAGE_MODELS;
}

interface Interaction {
  steps?: {
    type?: string;
    search_suggestions?: string;
    result?: { search_suggestions?: string }[];
    content?: {
      type?: string;
      data?: string;
      mime_type?: string;
      annotations?: { type?: string; url?: string; title?: string }[];
    }[];
  }[];
}

interface ImageData {
  data: string;
  mimeType: string;
}

/** What Google Search gave a picture, which has to be shown with it. */
export interface Found {
  suggestions?: string;
  sources: { url: string; title: string }[];
}

const SEARCH_TOOL = { type: "google_search", search_types: ["web_search", "image_search"] };

const imagePart = (image: ImageData) => ({ type: "image", mime_type: image.mimeType, data: image.data });

function foundIn(steps: NonNullable<Interaction["steps"]>): Found | undefined {
  const results = steps.filter((s) => s.type === "google_search_result");
  const suggestions = results
    .flatMap((s) => [s, ...(s.result ?? [])])
    .map((r) => r.search_suggestions)
    .find(Boolean);
  const cited = steps
    .flatMap((s) => s.content ?? [])
    .flatMap((c) => c.annotations ?? [])
    .filter((a) => a.type === "url_citation" && a.url?.startsWith("https://"))
    .map((a) => ({ url: a.url!, title: (a.title ?? "").slice(0, 80) }));
  const sources = [...new Map(cited.map((s) => [s.title || s.url, s])).values()].slice(0, 6);
  return suggestions || sources.length ? { suggestions, sources } : undefined;
}

/**
 * Edit a photo with a Gemini image model. Google is asked not to store the exchange.
 * The output keeps the input's shape unless told otherwise. With `references` there are
 * several inputs, so the photo goes last and its shape is given. `search` lets the model
 * look things up with Google, and is dropped if the key or model won't have it.
 */
export async function geminiImage(
  prompt: string,
  image: ImageData,
  { references = [], search = false, aspectRatio }: { references?: ImageData[]; search?: boolean; aspectRatio?: string } = {}
) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");

  const input = [
    { type: "text", text: prompt },
    ...references.flatMap((r) => [{ type: "text", text: "Item to use:" }, imagePart(r)]),
    ...(references.length ? [{ type: "text", text: "Photograph to edit:" }] : []),
    imagePart(image),
  ];
  const ask = (model: string, searching: boolean) =>
    fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key, "Api-Revision": "2026-05-20" },
      body: JSON.stringify({
        model,
        store: false,
        input,
        ...(searching ? { tools: [SEARCH_TOOL] } : {}),
        response_format: {
          type: "image",
          mime_type: "image/jpeg",
          image_size: "2K",
          ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
        },
      }),
      signal: AbortSignal.timeout(90_000),
    });

  const models = geminiImageModels();
  let res: Response | undefined;
  let model = "";
  for (model of models) {
    res = await ask(model, search);
    if (search && [400, 403, 429].includes(res.status)) {
      console.warn(`Search refused on ${model}:`, (await failure(res)).message);
      res = await ask(model, false);
    }
    if (res.status !== 404) break;
    console.warn(`No image model ${model} on this key`);
  }
  if (!res?.ok) throw await failure(res!);

  const steps = ((await res.json()) as Interaction).steps ?? [];
  const out = steps
    .filter((s) => s.type === "model_output")
    .flatMap((s) => s.content ?? [])
    .find((c) => c.type === "image" && c.data);
  if (!out?.data) throw new Error(`${model} returned no picture`);
  return { data: out.data, mimeType: out.mime_type ?? "image/jpeg", model, found: foundIn(steps) };
}
