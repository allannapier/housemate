import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiImage, type Reference } from "@/lib/gemini";
import { overLimit } from "@/lib/limits";
import { nameChange } from "@/lib/naming";
import { fromOwnPage } from "@/lib/ownPage";
import { photoFrom, pictureFailure, refuse } from "@/lib/pictureRoute";
import { ASPECT_RATIOS, MAX_ITEMS, MAX_REQUEST } from "@/lib/projects";
import { redact } from "@/lib/redact";
import { remodelPrompt } from "@/lib/remodelling";

/** Item pictures are sent much smaller than the photo. */
const MAX_ITEM_CHARS = 2_000_000;

const text = (v: unknown, max: number) => (typeof v === "string" ? redact(v.trim().slice(0, max)) : "");

/** A photo and a change in; the photo with the change made, and a name for it, out. Nothing is stored here. */
export async function POST(req: NextRequest) {
  if (!fromOwnPage(req)) return refuse("Not allowed", 403);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return refuse("Invalid JSON body", 400);

  const photo = photoFrom(body.imageBase64, body.mimeType);
  if (photo instanceof NextResponse) return photo;
  const request = text(body.request, MAX_REQUEST);
  if (!request) return refuse("Say what to change.", 400);

  const sent: unknown = body.items ?? [];
  if (!Array.isArray(sent) || sent.length > MAX_ITEMS) return refuse(`Add up to ${MAX_ITEMS} item photos.`, 400);
  const items: Reference[] = [];
  for (const item of sent) {
    const picture = photoFrom(item?.imageBase64, item?.mimeType, MAX_ITEM_CHARS);
    if (picture instanceof NextResponse) return picture;
    items.push({ ...picture, label: text(item?.name, 80) });
  }
  const have = (Array.isArray(body.have) ? body.have : []).slice(0, 30).map((name: unknown) => text(name, 80));

  if (!geminiConfigured()) return refuse("Changing photos needs a Gemini key.", 503);

  // Making a picture costs far more than anything else, so it has a daily limit of its own.
  const refused = await overLimit(req, "clean");
  if (refused) return refused;

  const prompt = remodelPrompt({ subject: text(body.subject, 60), request, items: items.length });
  try {
    // The name is made alongside the picture, as part of the same go.
    const naming = nameChange(request, items.map((i) => i.label ?? ""), have.filter(Boolean));
    const out = await geminiImage(prompt, photo, {
      references: items,
      // With the item in hand there is nothing to look up.
      search: !items.length,
      aspectRatio: items.length ? ASPECT_RATIOS.find((r) => r === body.aspectRatio) : undefined,
    });
    return NextResponse.json({
      imageBase64: out.data,
      mimeType: out.mimeType,
      model: out.model,
      found: out.found,
      ...(await naming),
    });
  } catch (err) {
    console.error("remodel failed", err);
    return pictureFailure(err, "Changing photos", "Gemini couldn’t make that change. Try saying it another way.");
  }
}
