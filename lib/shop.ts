/**
 * Shop results from Channel3 (https://channel3.ai/docs), whose buy links pay a commission.
 * Server only: the key never reaches the browser.
 */
import type { Product } from "./shoot";

const SEARCH = "https://api.trychannel3.com/v1/search";
const COUNTRIES = "US GB AU CA IE DE AT FR BE IT ES NL SE FI PT CZ GR RO CH PL".split(" ");
const LIMIT = 8;
const MAX_IMAGE_BYTES = 6_000_000;

export const shopConfigured = () => !!process.env.CHANNEL3_API_KEY;

export class ShopError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** The shops of the visitor's own country, as Cloudflare sees it, or British ones. */
export const shopCountry = (from: string | null) => (from && COUNTRIES.includes(from) ? from : "GB");

interface Offer {
  url?: string;
  domain?: string;
  /** The API's schema calls the figure `price`; some of its examples say `amount`. */
  price?: { price?: number; amount?: number; currency?: string };
  availability?: string;
  max_commission_rate?: number;
}
interface Listed {
  id?: string;
  title?: string;
  images?: { url?: string; cleaned_url?: string | null; is_main_image?: boolean }[];
  offers?: Offer[];
}

const https = (url: unknown): url is string => typeof url === "string" && url.startsWith("https://") && URL.canParse(url);

const costOf = (o: Offer) => o.price?.price ?? o.price?.amount;

/** One card: its picture and the cheapest shop that pays, or the cheapest if none does. */
function toProduct(listed: Listed): Product | null {
  const images = [...(listed.images ?? [])].sort((a, b) => Number(!!b.is_main_image) - Number(!!a.is_main_image));
  // The cut-out without a background first: it is the better picture of the thing alone.
  const image = images.flatMap((i) => [i.cleaned_url, i.url]).find(https);
  const offers = (listed.offers ?? []).filter(
    (o) => https(o.url) && typeof costOf(o) === "number" && o.price?.currency && o.availability !== "OutOfStock"
  );
  const pays = (o: Offer) => ((o.max_commission_rate ?? 0) > 0 ? 0 : 1);
  const [offer] = offers.sort((a, b) => pays(a) - pays(b) || costOf(a)! - costOf(b)!);
  if (!listed.id || !listed.title || !image || !offer) return null;
  return {
    id: listed.id,
    title: listed.title.slice(0, 140),
    image,
    price: costOf(offer)!,
    currency: offer.price!.currency!,
    shop: (offer.domain ?? new URL(offer.url!).hostname).replace(/^www\./, ""),
    url: offer.url!,
  };
}

export async function searchShops(query: string, country: string): Promise<Product[]> {
  const res = await fetch(SEARCH, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": process.env.CHANNEL3_API_KEY! },
    body: JSON.stringify({ query, limit: LIMIT, config: { country } }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new ShopError(res.status, (await res.text()).slice(0, 300));
  const body = (await res.json()) as { products?: Listed[] };
  return (body.products ?? []).flatMap((p) => toProduct(p) ?? []);
}

/*
 * To put a product in a room the browser needs the picture's bytes, which shops' servers
 * don't let it read. Our server fetches them, but only for pictures it signed in a search,
 * so it can't be made to fetch anything else.
 */
async function hmacKey() {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`picture ${process.env.CHANNEL3_API_KEY}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signPicture(url: string): Promise<string> {
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(), new TextEncoder().encode(url));
  return Buffer.from(signature).toString("base64url");
}

export async function signedPicture(url: string, signature: string): Promise<boolean> {
  return crypto.subtle.verify("HMAC", await hmacKey(), Buffer.from(signature, "base64url"), new TextEncoder().encode(url));
}

/** A product picture's bytes, or null if it is not a picture we can pass on. */
export async function fetchPicture(url: string): Promise<{ data: ArrayBuffer; type: string } | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  const type = res?.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  // No SVG: it can carry script, and this is served from our own address.
  if (!res?.ok || !/^image\/(jpeg|png|webp|avif|gif)$/.test(type)) return null;
  if (Number(res.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) return null;
  const data = await res.arrayBuffer();
  return data.byteLength <= MAX_IMAGE_BYTES ? { data, type } : null;
}
