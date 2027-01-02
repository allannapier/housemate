import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, before, test } from "node:test";
import { NextRequest } from "next/server";
import { GET as picture } from "@/app/api/shop/picture/route";
import { POST as shop } from "@/app/api/shop/route";
import { SESSION_COOKIE, signSession } from "@/lib/auth";
import { bind, d1, unbind } from "./fakes";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const name of ["CHANNEL3_API_KEY", "HOME_DAILY_SEARCHES"]) delete process.env[name];
  unbind();
});

let cookie = "";
before(async () => {
  process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  process.env.ALLOWED_EMAILS = "me@example.com";
  const session = await signSession({ kind: "google", email: "me@example.com", exp: Date.now() / 1000 + 600 });
  cookie = `${SESSION_COOKIE}=${session}`;
});

const search = (query: unknown, headers: Record<string, string> = {}) =>
  shop(
    new NextRequest("http://test/api/shop", {
      method: "POST",
      body: JSON.stringify({ query }),
      headers: { cookie, origin: "http://test", ...headers },
    })
  );

/** Stand in for Channel3 and the shops' picture servers. */
function web(reply: () => Response) {
  process.env.CHANNEL3_API_KEY = "shop-key";
  const sent: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    sent.push({ url, init });
    return reply();
  }) as typeof fetch;
  return sent;
}

const offer = (domain: string, price: number, extra: object = {}) => ({
  domain,
  url: `https://www.buy.trychannel3.com/${domain}`,
  price: { price, currency: "GBP" },
  availability: "InStock",
  ...extra,
});
const listed = (id: string, offers: object[], image = "https://cdn.example/sofa.jpg") => ({
  id,
  title: `Sofa ${id}`,
  images: [{ url: "https://cdn.example/room.jpg" }, { url: image, is_main_image: true }],
  offers,
});

test("shop results have the cheapest shop that pays commission, and nothing unusable", async () => {
  const sent = web(() =>
    Response.json({
      products: [
        listed("a", [
          offer("cheap.example", 100),
          offer("www.dear.example", 300, { max_commission_rate: 0.05 }),
          offer("pays.example", 200, { max_commission_rate: 0.05 }),
          offer("gone.example", 50, { max_commission_rate: 0.05, availability: "OutOfStock" }),
        ]),
        listed("b", [offer("x.example", 10, { url: "javascript:alert(1)" })]),
        listed("c", [offer("x.example", 10)], "http://cdn.example/plain.jpg"),
        listed("d", []),
        listed("e", [offer("x.example", 0, { price: { amount: 25, currency: "GBP" } })]),
      ],
    })
  );
  const res = await search("green sofa SW1A 1AA", { "cf-ipcountry": "US" });
  const { products } = await res.json();
  assert.deepEqual(
    products.map((p: { id: string }) => p.id),
    ["a", "c", "e"] // c's main picture isn't https, so its other one is used
  );
  assert.equal(products[1].image, "https://cdn.example/room.jpg");
  assert.equal(products[2].price, 25);
  const { signature, ...first } = products[0];
  assert.deepEqual(first, {
    id: "a",
    title: "Sofa a",
    image: "https://cdn.example/sofa.jpg",
    price: 200,
    currency: "GBP",
    shop: "pays.example",
    url: "https://www.buy.trychannel3.com/pays.example",
  });
  assert.ok(signature);
  assert.equal(sent[0].url, "https://api.trychannel3.com/v1/search");
  assert.equal(new Headers(sent[0].init!.headers).get("x-api-key"), "shop-key");
  assert.deepEqual(JSON.parse(sent[0].init!.body as string), {
    query: "green sofa", // no postcode
    limit: 8,
    config: { country: "US" },
  });

  await search("sofa", { "cf-ipcountry": "XX" });
  assert.equal(JSON.parse(sent[1].init!.body as string).config.country, "GB");
});

test("shop search refuses other sites and empty searches, and says when it has no key", async () => {
  const sent = web(() => Response.json({ products: [] }));
  assert.equal((await search("sofa", { origin: "http://elsewhere" })).status, 403);
  assert.equal((await search("  ")).status, 400);
  delete process.env.CHANNEL3_API_KEY;
  const res = await search("sofa");
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /aren’t set up/);
  assert.equal(sent.length, 0);
});

test("shop searches have a daily cap of their own, and a used-up month is said plainly", async () => {
  const db = new DatabaseSync(":memory:");
  bind({ DB: d1(db) });
  process.env.HOME_DAILY_SEARCHES = "1";
  const sent = web(() => new Response("pay up", { status: 402 }));
  const spent = await search("sofa");
  assert.equal(spent.status, 503);
  assert.match((await spent.json()).error, /this month/);
  const over = await search("sofa");
  assert.equal(over.status, 429);
  assert.match((await over.json()).error, /shop search limit/);
  assert.equal(sent.length, 1);
  const rows = db.prepare("SELECT scope FROM gemini_usage").all() as { scope: string }[];
  assert.deepEqual(rows.map((r) => r.scope), ["shop:home:me@example.com"]);
});

test("only pictures that a search signed are fetched, and only pictures are passed on", async () => {
  let reply = () => Response.json({ products: [listed("a", [offer("x.example", 10)])] });
  const sent = web(() => reply());
  const { products } = await (await search("sofa")).json();
  const { image, signature } = products[0];
  const get = (url: string, sig: string) =>
    picture(new NextRequest(`http://test/api/shop/picture?${new URLSearchParams({ url, signature: sig })}`));

  reply = () => new Response("jpeg bytes", { headers: { "content-type": "image/jpeg" } });
  const ok = await get(image, signature);
  assert.equal(ok.headers.get("content-type"), "image/jpeg");
  assert.equal(ok.headers.get("x-robots-tag"), "noindex");
  assert.equal(await ok.text(), "jpeg bytes");

  const before = sent.length;
  assert.equal((await get("https://elsewhere.example/x.jpg", signature)).status, 403);
  assert.equal((await get(image, "")).status, 403);
  assert.equal(sent.length, before);

  reply = () => new Response("<svg onload=alert(1)>", { headers: { "content-type": "image/svg+xml" } });
  assert.equal((await get(image, signature)).status, 502);
});
