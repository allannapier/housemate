import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiJson, SAFETY_RULES } from "@/lib/gemini";
import { demoAnalyse } from "@/lib/demoResponses";
import type { AnalyseResult } from "@/lib/types";

const PHOTO_TYPES = ["room", "appliance", "utility", "drawer", "problem"];
const MAX_BASE64_CHARS = 8_000_000; // ~6MB image

export async function POST(req: NextRequest) {
  let body: { imageBase64?: string; mimeType?: string; photoType?: string; note?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const photoType = PHOTO_TYPES.includes(body.photoType ?? "") ? body.photoType! : "room";
  const note = typeof body.note === "string" ? body.note.slice(0, 500) : "";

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
    return NextResponse.json(demoAnalyse(photoType));
  }

  const prompt = `You are Housemate, a home agent that learns a house from photos.
Analyse this photo. The user says it is a "${photoType}" photo.${note ? ` User note: "${note}".` : ""}

Extract everything useful for a house profile. Return ONLY JSON in exactly this shape:
{
  "summary": "one or two sentences on what the photo shows",
  "appliances": [{"name":"","brand":"","model":"","location":"","notes":"","howTo":["step"]}],
  "utilities": [{"kind":"stopcock|fusebox|gasmeter|electricmeter|watermeter|boiler|other","label":"","location":"","notes":""}],
  "items": [{"name":"","location":"","detail":""}],
  "issues": [{"title":"","location":"","urgency":"monitor|diy|professional|urgent","likelyCause":"","steps":[""],"tools":[""],"costBand":"","safety":""}],
  "reminders": [{"title":"","due":"YYYY-MM-DD","detail":"","category":"service|safety|filter|warranty|other"}],
  "confidenceNotes": "anything you are unsure about"
}

Guidance:
- Appliances: read brand/model from labels or panels if visible; never invent a model number.
- Utilities: stopcock, fuse box/consumer unit, meters — location wording should help someone find it in an emergency.
- Items: for drawers/shelves/cupboards, list the individually useful things (batteries, keys, chargers, tools), not every piece of clutter.
- Issues: only if the photo shows a problem (damp, crack, leak, damage).
- Reminders: only sensible ones (service, filter, batteries) with a due date within the next year.
- Empty arrays are fine. Locations: use the user's note or obvious room cues; otherwise say "location to confirm".

${SAFETY_RULES}`;

  try {
    const result = await geminiJson<Omit<AnalyseResult, "demo">>([
      { text: prompt },
      { inline_data: { mime_type: mimeType, data: body.imageBase64 } },
    ]);
    return NextResponse.json({
      demo: false,
      summary: result.summary ?? "Photo analysed.",
      appliances: result.appliances ?? [],
      utilities: result.utilities ?? [],
      items: result.items ?? [],
      issues: result.issues ?? [],
      reminders: result.reminders ?? [],
      confidenceNotes: result.confidenceNotes,
    } satisfies AnalyseResult);
  } catch (err) {
    console.error("analyse failed", err);
    return NextResponse.json(
      { error: "Photo analysis failed. Please try again with a clearer photo." },
      { status: 502 }
    );
  }
}
