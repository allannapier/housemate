import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiFailure, geminiJson } from "@/lib/gemini";
import { demoAnalyse, demoCloseup } from "@/lib/demoResponses";
import { overLimit } from "@/lib/limits";
import { parseAnalysis, parseCloseup } from "@/lib/analysis";
import { analysePrompt, closeupPrompt } from "@/lib/prompts";
import { analyseSchema, closeupSchema } from "@/lib/schemas";

const MAX_BASE64_CHARS = 8_000_000; // ~6MB image

export async function POST(req: NextRequest) {
  let body: {
    imageBase64?: string;
    mimeType?: string;
    room?: string;
    note?: string;
    /** "closeup" is the second look at a label, given a crop of the first photo. */
    mode?: string;
    subject?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const room = typeof body.room === "string" ? body.room.trim().slice(0, 60) : "";
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
  const closeup = body.mode === "closeup";
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 80) : "";

  if (!body.imageBase64 || typeof body.imageBase64 !== "string") {
    return NextResponse.json({ error: "No image provided" }, { status: 400 });
  }
  if (body.imageBase64.length > MAX_BASE64_CHARS) {
    return NextResponse.json({ error: "Image too large (max ~6MB)" }, { status: 413 });
  }
  const mimeType = body.mimeType ?? "image/jpeg";
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(mimeType)) {
    return NextResponse.json({ error: "Unsupported image type" }, { status: 400 });
  }

  if (!geminiConfigured()) {
    return NextResponse.json(closeup ? demoCloseup() : demoAnalyse(room));
  }

  const refused = await overLimit(req);
  if (refused) return refused;

  const today = new Date().toISOString().slice(0, 10);
  const prompt = closeup ? closeupPrompt(subject) : analysePrompt({ room, note, today });

  try {
    const result = await geminiJson<unknown>(
      [{ text: prompt }, { inline_data: { mime_type: mimeType, data: body.imageBase64 } }],
      closeup ? closeupSchema : analyseSchema
    );
    return NextResponse.json(closeup ? parseCloseup(result) : parseAnalysis(result, room));
  } catch (err) {
    console.error("analyse failed", err);
    const { error, status } = geminiFailure(err, "Couldn’t read that photo. Try a clearer one.");
    return NextResponse.json({ error }, { status });
  }
}
