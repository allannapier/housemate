import { NextRequest, NextResponse } from "next/server";
import { refuse } from "@/lib/pictureRoute";
import { fetchPicture, shopConfigured, signedPicture } from "@/lib/shop";

/** A product's picture from a search, so the browser can put it in a room. */
export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get("url") ?? "";
  const signature = req.nextUrl.searchParams.get("signature") ?? "";
  if (!shopConfigured() || !(await signedPicture(url, signature))) return refuse("Not allowed", 403);
  const picture = await fetchPicture(url);
  if (!picture) return refuse("Couldn’t get that picture.", 502);
  return new NextResponse(picture.data, {
    headers: {
      "Content-Type": picture.type,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}
