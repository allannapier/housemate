import { NextRequest, NextResponse } from "next/server";
import { overLimit } from "@/lib/limits";
import { fromOwnPage } from "@/lib/ownPage";
import { refuse } from "@/lib/pictureRoute";
import { lookupShop, productPage, ShopError, shopConfigured, shopRefusal, signPicture } from "@/lib/shop";

const SCREENSHOT = "Add a screenshot of it instead.";

/** A link to a product in, the product with its picture out. Nothing is stored here. */
export async function POST(req: NextRequest) {
  if (!fromOwnPage(req)) return refuse("Not allowed", 403);
  const body = await req.json().catch(() => null);
  const link = productPage(body?.url);
  if (!link) return refuse("That isn’t a link to a web page.", 400);
  if (!shopConfigured()) return refuse(`Links can’t be read yet. ${SCREENSHOT}`, 503);

  // A lookup costs what a search does, so they share a cap.
  const refused = await overLimit(req, "shop");
  if (refused) return refused;

  const unread = `Couldn’t read a product from that link. ${SCREENSHOT}`;
  try {
    const product = await lookupShop(link);
    if (!product) return refuse(unread, 404);
    return NextResponse.json({ product: { ...product, signature: await signPicture(product.image) } });
  } catch (err) {
    console.error("product link failed", err);
    return refuse(...(shopRefusal(err instanceof ShopError ? err.status : 0) ?? ([unread, 502] as const)));
  }
}
