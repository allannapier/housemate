/** A product the owner has a link to, and a product's picture from our server. Browser only. */
import { itemPhoto } from "./photos";
import type { Product } from "./projects";

/** A product with our server's permission to fetch its picture. */
export type Listing = Product & { signature: string };

// With https://, starting www., or a site followed by a path, as "ikea.com/gb/…".
const LINK = /(?:https?:\/\/|www\.)[^\s<>"]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/[^\s<>"]+/i;

/** The first link in what was typed or shared: `text` as written, `url` as a full address. */
export function findLink(typed: string): { text: string; url: string } | null {
  // Punctuation after a link belongs to the sentence, not the address.
  const text = typed.match(LINK)?.[0].replace(/[.,;:!?)\]'’]+$/, "");
  if (!text) return null;
  const url = /^https?:/i.test(text) ? text : `https://${text}`;
  return URL.canParse(url) ? { text, url } : null;
}

export async function lookUp(url: string): Promise<Listing> {
  const res = await fetch("/api/shop/link", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data?.product) throw new Error(data?.error ?? "Couldn’t read that link just now.");
  return data.product;
}

/** The product's picture, ready to send with a room. */
export async function productPicture({ image, signature }: Listing): Promise<string> {
  try {
    const res = await fetch(`/api/shop/picture?${new URLSearchParams({ url: image, signature })}`);
    if (!res.ok) throw new Error();
    return await itemPhoto(new File([await res.blob()], "item"));
  } catch {
    throw new Error("Couldn’t get that picture. Try another, or add a screenshot of it.");
  }
}
