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

/**
 * Call Gemini generateContent and parse the reply as JSON.
 * Throws on HTTP errors or unparseable output so routes can
 * return a graceful error instead of crashing.
 */
export async function geminiJson<T>(parts: GeminiPart[]): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");

  const model = geminiModel();
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      }),
    }
  );

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Gemini API error ${res.status}: ${body.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? "")
    .join("")
    .trim();

  if (!text) throw new Error("Gemini returned an empty response");

  // Tolerate accidental code fences around the JSON.
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(cleaned) as T;
}

export const SAFETY_RULES = `
Safety rules you must always follow:
- Gas work, fixed electrics, structural issues and anything involving opening a boiler casing must be done by a qualified professional (in the UK: Gas Safe registered for gas). Say so plainly.
- For active leaks: advise turning off the stopcock first. For electrical faults: advise switching off the circuit at the fuse box. If someone smells gas: leave, do not touch switches, call the gas emergency line.
- Never invent a model number, location or fact you cannot see. Mark uncertainty instead.
- Give rough UK cost bands only as guidance, clearly labelled as estimates.
`.trim();
