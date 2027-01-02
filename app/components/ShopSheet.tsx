"use client";

import { useEffect, useRef, useState } from "react";
import { productPicture, type Listing } from "@/lib/productLink";
import { uid } from "@/lib/types";
import type { Attached } from "@/lib/useProjects";
import Icon from "./Icon";
import Sheet from "./Sheet";
import { COMMISSION, PAID_LINK, priceOf } from "./money";

interface Props {
  /** Search for this straight away. */
  find?: string;
  /** A change is being drawn, so nothing else can be. */
  busy: boolean;
  /** Draw this product in, from its picture. */
  onTry: (item: Attached) => void;
  onClose: () => void;
}

export default function ShopSheet({ find = "", busy, onTry, onClose }: Props) {
  const [query, setQuery] = useState(find);
  /** What came back. */
  const [found, setFound] = useState<Listing[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState<{ query: string; message: string } | null>(null);
  /** The product whose picture is on its way. */
  const [getting, setGetting] = useState("");
  /**
   * The props as they are once a picture has arrived, not as they were when asked for: the
   * project may have changed meanwhile. Nothing happens if the sheet has been closed.
   */
  const now = useRef<typeof onTry | null>(onTry);
  now.current = onTry;
  const asked = useRef(false);

  async function search(words: string) {
    setSearching(true);
    setFailed(null);
    const res = await fetch("/api/shop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: words }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok && data?.products) setFound(data.products);
    else {
      setFound(null);
      setFailed({ query: words, message: data?.error ?? "Couldn’t search the shops just now." });
    }
    setSearching(false);
  }

  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    if (find && !asked.current) {
      asked.current = true;
      search(find);
    }
    return () => {
      open.current = false;
    };
  }, []);

  async function tryIt(listing: Listing) {
    const { signature, ...product } = listing;
    setGetting(product.id);
    setFailed(null);
    try {
      const url = await productPicture(listing);
      if (open.current) now.current?.({ key: uid(), kind: "product", url, product });
    } catch (err) {
      setFailed({ query: product.title, message: (err as Error).message });
    }
    setGetting("");
  }

  return (
    <Sheet title="Search shops" onClose={onClose} className="tall">
      <form
        role="search"
        className="in"
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim() && !searching) search(query.trim());
        }}
      >
        <Icon name="search" size={20} />
        <input
          type="search"
          enterKeyHint="search"
          aria-label="Search shops"
          placeholder="green corner sofa"
          autoFocus={!find}
          maxLength={200}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </form>
      {searching && <p className="muted small" role="status">Searching the shops…</p>}
      {failed && (
        <div>
          <p className="error" role="alert">{failed.message}</p>
          <a
            className="textbtn"
            href={`https://www.google.com/search?tbm=shop&q=${encodeURIComponent(failed.query)}`}
            target="_blank"
            rel="noreferrer nofollow"
          >
            Search Google Shopping ↗
          </a>
        </div>
      )}
      {found && !found.length && <p className="muted small" role="status">Nothing found. Try fewer words.</p>}
      {!!found?.length && (
        <>
          <ul className="products" aria-label="Shop results">
            {found.map((p) => (
              <li key={p.id} className="product">
                <span className="art">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                </span>
                <b>{p.title}</b>
                <span className="muted">{p.shop}</span>
                <div className="pricerow">
                  <b>{priceOf(p)}</b>
                  <button className="try" aria-label={`Try ${p.title}`} disabled={busy || !!getting} onClick={() => tryIt(p)}>
                    {getting === p.id ? "Getting…" : "Try it"}
                  </button>
                </div>
                <a className="textbtn" aria-label={`View ${p.title} at ${p.shop}`} href={p.url} {...PAID_LINK}>
                  View at shop ↗
                </a>
              </li>
            ))}
          </ul>
          <p className="muted small">{COMMISSION}</p>
        </>
      )}
      {!found && !failed && !searching && <p className="muted small">Your search goes to Channel3, which finds the shops.</p>}
    </Sheet>
  );
}
