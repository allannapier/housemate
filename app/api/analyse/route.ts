import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiJson, SAFETY_RULES } from "@/lib/gemini";
import { demoAnalyse } from "@/lib/demoResponses";
import { parseAnalysis } from "@/lib/analysis";

const MAX_BASE64_CHARS = 8_000_000; // ~6MB image

export async function POST(req: NextRequest) {
  let body: { imageBase64?: string; mimeType?: string; room?: string; note?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const room = typeof body.room === "string" ? body.room.trim().slice(0, 60) : "";
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";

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
    return NextResponse.json(demoAnalyse(room));
  }

  const prompt = `You are Housemate, a home agent that learns a house from photos.
Analyse this photo.${room ? ` It was taken in: "${room}".` : ""}${note ? ` The user's note: "${note}".` : ""}
Today is ${new Date().toISOString().slice(0, 10)}.

Decide what the photo is mainly of and return ONLY JSON in exactly this shape:
{
  "kind": "place|appliance|utility",
  "name": "short title, e.g. Documents drawer, Combi boiler, Fuse box",
  "location": "where it is, e.g. Study, desk, second drawer",
  "brand": "",
  "model": "",
  "utilityKind": "stopcock|fusebox|gasmeter|electricmeter|watermeter|boiler|other",
  "notes": "one short sentence worth remembering, or empty",
  "steps": ["what to do if it stops working, max 4 short steps"],
  "items": [{"name":"","detail":"","box_2d":[ymin,xmin,ymax,xmax]}],
  "others": [{"kind":"appliance|utility","name":"","location":"","utilityKind":""}],
  "issues": [{"title":"","urgency":"monitor|diy|professional|urgent","advice":"one short sentence"}],
  "reminders": [{"title":"","due":"YYYY-MM-DD","category":"service|safety|filter|warranty|other"}]
}

Guidance:
- kind: "appliance" for a boiler or other machine, "utility" for a stopcock, fuse box or meter, otherwise "place" (drawer, shelf, cupboard, room).
- brand and model: only if readable; never invent them.
- steps: only for an appliance or utility.
- items: for a place, the individually useful things, not clutter. Put a count in the name if more than one, e.g. "Passports (2)". box_2d is the item's position in the photo, scaled 0-1000.
- others: other appliances or emergency locations clearly visible besides the main subject.
- issues: only if the photo shows a problem (damp, mould, crack, leak, damage).
- reminders: only sensible ones (service, batteries, filter) due within the next year.
- Build "location" from the room and note; never guess details you cannot see. Empty arrays are fine.

${SAFETY_RULES}`;

  try {
    const result = await geminiJson<unknown>([
      { text: prompt },
      { inline_data: { mime_type: mimeType, data: body.imageBase64 } },
    ]);
    return NextResponse.json(parseAnalysis(result, room));
  } catch (err) {
    console.error("analyse failed", err);
    return NextResponse.json({ error: "Couldn’t read that photo. Try a clearer one." }, { status: 502 });
  }
}
