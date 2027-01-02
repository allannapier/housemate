import { NextRequest, NextResponse } from "next/server";
import { cleaningPrompt } from "@/lib/cleaning";
import { GeminiError, geminiConfigured, geminiFailure, geminiImage } from "@/lib/gemini";
import { overLimit } from "@/lib/limits";
import { fromOwnPage } from "@/lib/ownPage";
import { redact } from "@/lib/redact";
import { STYLES } from "@/lib/shoot";

const MAX_BASE64_CHARS = 8_000_000; // ~6MB image

const text = (v: unknown, max: number) => (typeof v === "string" ? redact(v.trim().slice(0, max)) : "");
const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 20).map((x) => text(x, 80)).filter(Boolean) : []);
const refuse = (error: string, status: number) => NextResponse.json({ error }, { status });

/** One room photo in, the same room tidied or staged out. Nothing is stored here. */
export async function POST(req: NextRequest) {
  if (!fromOwnPage(req)) return refuse("Not allowed", 403);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return refuse("Invalid JSON body", 400);

  const { imageBase64, mimeType = "image/jpeg" } = body;
  if (!imageBase64 || typeof imageBase64 !== "string") return refuse("No image provided", 400);
  if (imageBase64.length > MAX_BASE64_CHARS) return refuse("Image too large (max ~6MB)", 413);
  if (typeof mimeType !== "string" || !/^image\/(jpeg|png|webp)$/.test(mimeType)) {
    return refuse("Unsupported image type", 400);
  }

  // There is no sample answer: a picture that only looked cleaned would mislead.
  if (!geminiConfigured()) return refuse("Cleaning needs a Gemini key.", 503);

  const refused = await overLimit(req, "clean");
  if (refused) return refused;

  const prompt = cleaningPrompt({
    room: text(body.room, 60),
    mode: body.mode === "staged" ? "staged" : "tidy",
    style: STYLES.find((s) => s.id === body.style)?.id ?? "bright",
    keep: list(body.keep),
    defects: list(body.defects),
    request: text(body.request, 200),
  });

  try {
    const out = await geminiImage(prompt, { data: imageBase64, mimeType });
    return NextResponse.json({ imageBase64: out.data, mimeType: out.mimeType, model: out.model });
  } catch (err) {
    console.error("clean failed", err);
    // Image models are only on paid keys, and a free one is refused or given no quota.
    const unpaid =
      err instanceof GeminiError &&
      ([403, 404].includes(err.status) ||
        /limit: 0\b/.test(err.message) ||
        (err.status === 400 && /billing|free tier/i.test(err.message)));
    if (unpaid) {
      return refuse("Photo cleaning isn’t available on this Gemini key.", 503);
    }
    const { error, status } = geminiFailure(err, "Gemini couldn’t clean that photo. Try again or use another shot.");
    return refuse(error, status);
  }
}
