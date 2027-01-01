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

/**
 * Call Gemini generateContent with structured output and parse the reply.
 * If the model rejects the schema, asks again with the schema in the prompt.
 * Throws on HTTP errors or unparseable output so routes can
 * return a graceful error instead of crashing.
 */
export async function geminiJson<T>(parts: GeminiPart[], schema: object): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel())}:generateContent`;
  const call = (parts: GeminiPart[], config: object) =>
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.2, responseMimeType: "application/json", ...config },
      }),
      signal: AbortSignal.timeout(45_000),
    });

  let res = await call(parts, { responseJsonSchema: schema });
  if (res.status === 400) {
    console.warn("Gemini rejected the structured request:", (await res.text().catch(() => "")).slice(0, 300));
    res = await call([...parts, { text: `Return ONLY JSON matching this JSON Schema: ${JSON.stringify(schema)}` }], {});
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new GeminiError(`Gemini API error ${res.status}: ${body.slice(0, 300)}`, res.status);
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  };
  const text = data.candidates?.[0]?.content?.parts
    ?.filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("")
    .trim();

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
