import { NextRequest, NextResponse } from "next/server";
import { refuse, savedHome, unavailable } from "@/lib/account";
import { photoKey, validPhotoId } from "@/lib/homeStore";

/** No SVG, which could carry a script. */
const TYPES = /^image\/(jpeg|png|webp|gif|avif|heic|heif)$/;
const MAX_BYTES = 12 * 1024 * 1024;

type Context = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Context) {
  const home = await savedHome(req);
  if (home instanceof NextResponse) return home;
  const { id } = await params;
  if (!validPhotoId(id)) return refuse("No such photo.", 404);
  try {
    const photo = await home.photos.get(photoKey(home.homeId, id));
    if (!photo) return refuse("No such photo.", 404);
    return new NextResponse(await photo.arrayBuffer(), {
      headers: {
        "Content-Type": photo.httpMetadata?.contentType ?? "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("couldn’t read a photo", err);
    return unavailable();
  }
}

export async function PUT(req: NextRequest, { params }: Context) {
  const home = await savedHome(req);
  if (home instanceof NextResponse) return home;
  const { id } = await params;
  const type = req.headers.get("content-type") ?? "";
  if (!validPhotoId(id) || !TYPES.test(type)) return refuse("That isn’t a photo.", 415);
  if (Number(req.headers.get("content-length")) > MAX_BYTES) return refuse("That photo is too big.", 413);
  try {
    const bytes = await req.arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) return refuse("That photo is too big.", 413);
    await home.photos.put(photoKey(home.homeId, id), bytes, { httpMetadata: { contentType: type } });
    return NextResponse.json({});
  } catch (err) {
    console.error("couldn’t keep a photo", err);
    return unavailable();
  }
}
