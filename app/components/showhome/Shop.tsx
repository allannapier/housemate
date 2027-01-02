"use client";

import { useState } from "react";
import { itemPhoto } from "@/lib/photos";
import type { Product } from "@/lib/shoot";

type Result = Product & { signature: string };

export function priceOf({ price, currency }: Product) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(price);
  } catch {
    return `${currency} ${price}`;
  }
}

/** Buy links pay a commission, so they are marked as paid links for search engines. */
export const PAID_LINK = { target: "_blank", rel: "sponsored nofollow noreferrer" };
export const COMMISSION = "We may earn a commission when you buy through links.";

interface Props {
  /** A change is being drawn, so nothing else can be. */
  busy: boolean;
  /** Draw this product into the room, from its picture. */
  onTry: (picture: string, product: Product) => void;
}

export default function Shop({ busy, onTry }: Props) {
  const [query, setQuery] = useState("");
  /** What was searched for, and what came back. */
  const [found, setFound] = useState<{ query: string; products: Result[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState<{ query: string; message: string } | null>(null);
  /** The product whose picture is on its way. */
  const [getting, setGetting] = useState("");

  async function search(asked: string) {
    setSearching(true);
    setFailed(null);
    const res = await fetch("/api/shop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: asked }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok && data?.products) setFound({ query: asked, products: data.products });
    else {
      setFound(null);
      setFailed({ query: asked, message: data?.error ?? "Couldn’t search the shops just now." });
    }
    setSearching(false);
  }

  async function tryIt({ signature, ...product }: Result) {
    setGetting(product.id);
    setFailed(null);
    try {
      const res = await fetch(`/api/shop/picture?${new URLSearchParams({ url: product.image, signature })}`);
      if (!res.ok) throw new Error();
      onTry(await itemPhoto(new File([await res.blob()], "item")), product);
    } catch {
      setFailed({ query: product.title, message: "Couldn’t get that picture. Try another." });
    }
    setGetting("");
  }

  return (
    <div className="shop">
      <label className="l" htmlFor="shop">Shop for it</label>
      <form
        className="shopbar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim() && !searching) search(query.trim());
        }}
      >
        <input
          id="shop"
          type="search"
          className="in"
          maxLength={100}
          placeholder="e.g. green velvet sofa"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="chip" disabled={searching || !query.trim()}>Search</button>
      </form>
      {searching && <p className="muted small" role="status">Searching the shops…</p>}
      {failed && (
        <>
          <p className="error" role="alert">{failed.message}</p>
          <a
            className="textbtn inline shoplink"
            href={`https://www.google.com/search?tbm=shop&q=${encodeURIComponent(failed.query)}`}
            target="_blank"
            rel="noreferrer nofollow"
          >
            Search Google Shopping ↗
          </a>
        </>
      )}
      {found && !found.products.length && <p className="muted small" role="status">Nothing found. Try fewer words.</p>}
      {!!found?.products.length && (
        <>
          <p className="muted small">{COMMISSION}</p>
          <ul className="products" aria-label="Shop results">
            {found.products.map((p) => (
              <li key={p.id} className="product">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                <span className="name">{p.title}</span>
                <span className="price">
                  <b>{priceOf(p)}</b> <span className="muted">{p.shop}</span>
                </span>
                <span className="acts">
                  <button className="chip try" aria-label={`Try ${p.title} in your room`} disabled={busy || !!getting} onClick={() => tryIt(p)}>
                    {getting === p.id ? "Getting…" : "Try it"}
                  </button>
                  <a className="textbtn" aria-label={`Buy ${p.title} at ${p.shop}`} href={p.url} {...PAID_LINK}>
                    Buy ↗
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
