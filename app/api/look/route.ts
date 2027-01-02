import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiFailure, geminiJson } from "@/lib/gemini";
import { overLimit } from "@/lib/limits";
import { LOOK_SCHEMA, lookPrompt, toLook, type Look } from "@/lib/look";
import { fromOwnPage } from "@/lib/ownPage";
import { photoFrom, refuse } from "@/lib/pictureRoute";

/** A photo in, what it is of out. Nothing is stored here. */
export async function POST(req: NextRequest) {
  if (!fromOwnPage(req)) return refuse("Not allowed", 403);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return refuse("Invalid JSON body", 400);
  const photo = photoFrom(body.imageBase64, body.mimeType);
  if (photo instanceof NextResponse) return photo;
  if (!geminiConfigured()) return refuse("Reading photos needs a Gemini key.", 503);

  const refused = await overLimit(req);
  if (refused) return refused;

  try {
    const raw = await geminiJson<Partial<Look>>(
      [{ text: lookPrompt }, { inline_data: { mime_type: photo.mimeType, data: photo.data } }],
      LOOK_SCHEMA
    );
    return NextResponse.json(toLook(raw));
  } catch (err) {
    console.error("look failed", err);
    const { error, status } = geminiFailure(err, "Couldn’t tell what’s in that photo.");
    return refuse(error, status);
  }
}
