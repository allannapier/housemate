import { NextRequest, NextResponse } from "next/server";
import { cleaningPrompt } from "@/lib/cleaning";
import { geminiConfigured, geminiImage } from "@/lib/gemini";
import { overLimit } from "@/lib/limits";
import { fromOwnPage } from "@/lib/ownPage";
import { photoFrom, pictureFailure, refuse } from "@/lib/pictureRoute";
import { redact } from "@/lib/redact";
import { STYLES } from "@/lib/shoot";

const text = (v: unknown, max: number) => (typeof v === "string" ? redact(v.trim().slice(0, max)) : "");
const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 20).map((x) => text(x, 80)).filter(Boolean) : []);

/** One room photo in, the same room tidied or staged out. Nothing is stored here. */
export async function POST(req: NextRequest) {
  if (!fromOwnPage(req)) return refuse("Not allowed", 403);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return refuse("Invalid JSON body", 400);

  const photo = photoFrom(body.imageBase64, body.mimeType);
  if (photo instanceof NextResponse) return photo;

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
    const out = await geminiImage(prompt, photo);
    return NextResponse.json({ imageBase64: out.data, mimeType: out.mimeType, model: out.model });
  } catch (err) {
    console.error("clean failed", err);
    return pictureFailure(err, "Photo cleaning", "Gemini couldn’t clean that photo. Try again or use another shot.");
  }
}
