/**
 * Shop results from Channel3 (https://channel3.ai/docs), whose buy links pay a commission.
 * Server only: the key never reaches the browser.
 */
import type { Product } from "./projects";

const API = "https://api.trychannel3.com/v1";
const COUNTRIES = "US GB AU CA IE DE AT FR BE IT ES NL SE FI PT CZ GR RO CH PL".split(" ");
const LIMIT = 8;
const MAX_IMAGE_BYTES = 6_000_000;

export const shopConfigured = () => !!process.env.CHANNEL3_API_KEY;

export class ShopError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** What to say when Channel3 refuses for its own reasons, whatever was asked for. */
export function shopRefusal(status: number): [string, number] | null {
  if (status === 402) return ["Shop search has used up its searches for this month.", 503];
  if (status === 429) return ["Shop search is busy. Try again in a moment.", 429];
  return null;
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

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");
const shopOf = (o: Offer) => bare(o.domain ?? new URL(o.url!).hostname);
const priced = (o: Offer) => https(o.url) && typeof costOf(o) === "number" && !!o.price?.currency;

/**
 * Some shops' pictures are listed with their server's address written twice, which is refused.
 * Only a repeat of the same server goes: an image service may carry another address on purpose.
 */
const once = (url: string) => url.replace(/^(https:\/\/[^/?#]+\/)(?:\1)+/, "$1");

function pictureOf(listed: Listed): string | undefined {
  const images = [...(listed.images ?? [])].sort((a, b) => Number(!!b.is_main_image) - Number(!!a.is_main_image));
  // The cut-out without a background first: it is the better picture of the thing alone.
  const found = images.flatMap((i) => [i.cleaned_url, i.url]).find(https);
  return found && once(found);
}

const withOffer = (offer: Offer) => ({
  price: costOf(offer)!,
  currency: offer.price!.currency!,
  shop: shopOf(offer),
  url: offer.url!,
});

/** One card: its picture and the cheapest shop that pays, or the cheapest if none does. */
function toProduct(listed: Listed): Product | null {
  const image = pictureOf(listed);
  const offers = (listed.offers ?? []).filter((o) => priced(o) && o.availability !== "OutOfStock");
  const pays = (o: Offer) => ((o.max_commission_rate ?? 0) > 0 ? 0 : 1);
  const [offer] = offers.sort((a, b) => pays(a) - pays(b) || costOf(a)! - costOf(b)!);
  if (!listed.id || !listed.title || !image || !offer) return null;
  return { id: listed.id, title: listed.title.slice(0, 140), image, ...withOffer(offer) };
}

/**
 * The product on a page the owner linked to. They may own it already, so it needs no price
 * or stock, and the link stays with their shop: another, cheaper one is never swapped in.
 */
function toLinked(listed: Listed, link: URL): Product | null {
  const image = pictureOf(listed);
  if (!listed.id || !listed.title || !image) return null;
  const site = bare(link.hostname);
  const theirs = (listed.offers ?? [])
    .filter((o) => priced(o) && (site === shopOf(o) || site.endsWith(`.${shopOf(o)}`)))
    .sort((a, b) => Number(a.availability === "OutOfStock") - Number(b.availability === "OutOfStock"));
  const where = theirs.length ? withOffer(theirs[0]) : { shop: site, url: link.href };
  return { id: listed.id, title: listed.title.slice(0, 140), image, ...where };
}

async function channel3<T>(endpoint: string, body: object, timeout: number): Promise<T> {
  const res = await fetch(`${API}/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": process.env.CHANNEL3_API_KEY! },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new ShopError(res.status, (await res.text()).slice(0, 300));
  return (await res.json()) as T;
}

export async function searchShops(query: string, country: string): Promise<Product[]> {
  const body = await channel3<{ products?: Listed[] }>("search", { query, limit: LIMIT, config: { country } }, 10_000);
  return (body.products ?? []).flatMap((p) => toProduct(p) ?? []);
}

/** Channel3 reads the page, so our server never fetches an address a visitor typed. */
export async function lookupShop(link: URL): Promise<Product | null> {
  // A page it hasn't seen is fetched while we wait, which takes longer than a search.
  const body = await channel3<{ product?: Listed }>("lookup", { url: link.href }, 30_000);
  return body.product ? toLinked(body.product, link) : null;
}

/** A web page's address worth looking up, or null. */
export function productPage(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 2000 || !URL.canParse(value)) return null;
  const url = new URL(value);
  // A name with a dot that isn't a number: a public site, not something on a private network.
  if (!/^https?:$/.test(url.protocol) || !/\.[a-z][a-z0-9-]+$/i.test(url.hostname)) return null;
  url.username = url.password = "";
  return url;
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
