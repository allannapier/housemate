import { NextRequest, NextResponse } from "next/server";
import { overLimit } from "@/lib/limits";
import { fromOwnPage } from "@/lib/ownPage";
import { refuse } from "@/lib/pictureRoute";
import { redact } from "@/lib/redact";
import { searchShops, ShopError, shopConfigured, shopCountry, signPicture } from "@/lib/shop";

/** What to look for in, products with prices and buy links out. Nothing is stored here. */
export async function POST(req: NextRequest) {
  if (!fromOwnPage(req)) return refuse("Not allowed", 403);
  const body = await req.json().catch(() => null);
  const query = typeof body?.query === "string" ? redact(body.query.trim().slice(0, 100)) : "";
  if (!query) return refuse("Say what to look for.", 400);
  if (!shopConfigured()) return refuse("Shop results aren’t set up yet.", 503);

  // Searches cost money past the free ones, so they are capped like Gemini is.
  const refused = await overLimit(req, "shop");
  if (refused) return refused;

  try {
    const found = await searchShops(query, shopCountry(req.headers.get("cf-ipcountry")));
    const products = await Promise.all(found.map(async (p) => ({ ...p, signature: await signPicture(p.image) })));
    return NextResponse.json({ products });
  } catch (err) {
    console.error("shop search failed", err);
    const status = err instanceof ShopError ? err.status : 0;
    if (status === 402) return refuse("Shop search has used up its searches for this month.", 503);
    if (status === 429) return refuse("Shop search is busy. Try again in a moment.", 429);
    return refuse("Couldn’t search the shops just now.", 502);
  }
}
