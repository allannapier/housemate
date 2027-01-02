"use client";

import { useRef, useState } from "react";
import { findLink, lookUp, productPicture, type Listing } from "@/lib/productLink";
import type { Product } from "@/lib/shoot";

export function priceOf({ price, currency }: Product) {
  if (price === undefined) return "";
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
  const [found, setFound] = useState<{ products: Listing[] } | null>(null);
  const [searching, setSearching] = useState(false);
  /** `query` is what to offer Google Shopping, where that would help. */
  const [failed, setFailed] = useState<{ query?: string; message: string } | null>(null);
  /** The product whose picture is on its way. */
  const [getting, setGetting] = useState("");
  const link = findLink(query);
  /**
   * The props as they are once a link or picture has arrived, not as they were when asked for:
   * the room may have changed meanwhile, and the next change must build on how it is now.
   */
  const now = useRef({ busy, onTry });
  now.current = { busy, onTry };

  /** A link is to one product they mean to see, so it goes straight into the room. */
  async function follow(url: string) {
    setSearching(true);
    setFailed(null);
    setFound(null);
    try {
      const product = await lookUp(url);
      setFound({ products: [product] });
      if (!now.current.busy) await tryIt(product);
    } catch (err) {
      setFailed({ message: (err as Error).message });
    }
    setSearching(false);
  }

  async function search(asked: string) {
    setSearching(true);
    setFailed(null);
    const res = await fetch("/api/shop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: asked }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok && data?.products) setFound({ products: data.products });
    else {
      setFound(null);
      setFailed({ query: asked, message: data?.error ?? "Couldn’t search the shops just now." });
    }
    setSearching(false);
  }

  async function tryIt(listing: Listing) {
    const { signature, ...product } = listing;
    setGetting(product.id);
    setFailed(null);
    try {
      const picture = await productPicture(listing);
      now.current.onTry(picture, product);
    } catch (err) {
      setFailed({ query: product.title, message: (err as Error).message });
    }
    setGetting("");
  }

  return (
    <div className="shop">
      <label className="l" htmlFor="shop">Find it, or paste a link</label>
      <form
        className="shopbar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (!query.trim() || searching) return;
          if (link) follow(link.url);
          else search(query.trim());
        }}
      >
        <input
          id="shop"
          type="search"
          className="in"
          // Room for a long link. The server keeps only the start of a search.
          maxLength={2000}
          placeholder="green velvet sofa, or a link"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="chip" disabled={searching || !query.trim()}>{link ? "Show" : "Search"}</button>
      </form>
      {searching && <p className="muted small" role="status">{link ? "Reading the link…" : "Searching the shops…"}</p>}
      {failed && (
        <>
          <p className="error" role="alert">{failed.message}</p>
          {failed.query && (
            <a
              className="textbtn inline shoplink"
              href={`https://www.google.com/search?tbm=shop&q=${encodeURIComponent(failed.query)}`}
              target="_blank"
              rel="noreferrer nofollow"
            >
              Search Google Shopping ↗
            </a>
          )}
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
                  {p.price !== undefined && <b>{priceOf(p)}</b>} <span className="muted">{p.shop}</span>
                </span>
                <span className="acts">
                  <button className="chip try" aria-label={`Try ${p.title} in your room`} disabled={busy || !!getting} onClick={() => tryIt(p)}>
                    {getting === p.id ? "Getting…" : "Try it"}
                  </button>
                  <a
                    className="textbtn"
                    aria-label={`${p.price === undefined ? "View" : "Buy"} ${p.title} at ${p.shop}`}
                    href={p.url}
                    {...PAID_LINK}
                  >
                    {p.price === undefined ? "View" : "Buy"} ↗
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
