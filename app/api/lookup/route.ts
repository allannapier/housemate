import { NextRequest, NextResponse } from "next/server";
import { GeminiError, geminiConfigured, geminiFailure, geminiSearch } from "@/lib/gemini";
import { parseLookup } from "@/lib/analysis";
import { overLimit } from "@/lib/limits";
import { lookupPrompt } from "@/lib/prompts";
import { redact } from "@/lib/redact";

const MAX_BASE64_CHARS = 4_000_000;

const text = (v: unknown, max: number) => (typeof v === "string" ? redact(v.trim().slice(0, max)) : "");

/** Search the web about one product. Only what describes the product is sent: no room, location or note. */
export async function POST(req: NextRequest) {
  let body: { name?: unknown; brand?: unknown; model?: unknown; facts?: unknown; imageBase64?: unknown; mimeType?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const product = {
    name: text(body?.name, 80),
    brand: text(body?.brand, 80),
    model: text(body?.model, 80),
    facts: Array.isArray(body?.facts) ? body.facts.slice(0, 20).map((f) => text(f, 200)).filter(Boolean) : [],
  };
  if (!product.name && !product.model) {
    return NextResponse.json({ error: "No product provided" }, { status: 400 });
  }
  const image = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
  if (image.length > MAX_BASE64_CHARS) {
    return NextResponse.json({ error: "Image too large" }, { status: 413 });
  }
  const mimeType = typeof body.mimeType === "string" ? body.mimeType : "image/jpeg";
  if (image && !/^image\/(jpeg|png|webp|heic|heif)$/.test(mimeType)) {
    return NextResponse.json({ error: "Unsupported image type" }, { status: 400 });
  }

  if (!geminiConfigured()) {
    return NextResponse.json({ error: "Web search needs a Gemini key." }, { status: 503 });
  }

  const refused = await overLimit(req);
  if (refused) return refused;

  try {
    const found = await geminiSearch([
      { text: lookupPrompt(product, !!image) },
      ...(image ? [{ inline_data: { mime_type: mimeType, data: image } }] : []),
    ]);
    return NextResponse.json(parseLookup(found.text, found.grounding));
  } catch (err) {
    console.error("lookup failed", err);
    // Quota and "not on this plan" look alike from here.
    if (err instanceof GeminiError && (err.status === 429 || err.status === 403)) {
      return NextResponse.json({ error: "Web search is over its limit, or not included on this Gemini key." }, { status: 429 });
    }
    const { error, status } = geminiFailure(err, "Couldn’t search just now. Please try again.");
    return NextResponse.json({ error }, { status });
  }
}
