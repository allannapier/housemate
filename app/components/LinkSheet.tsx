"use client";

import { useEffect, useRef, useState } from "react";
import { findLink, lookUp, productPicture } from "@/lib/productLink";
import { uid } from "@/lib/types";
import type { Attached } from "@/lib/useProjects";
import Icon from "./Icon";
import Sheet from "./Sheet";

/** Paste a link to a product, to attach it to the next change. */
export default function LinkSheet({ onAdd, onClose }: { onAdd: (item: Attached) => void; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [getting, setGetting] = useState(false);
  const [error, setError] = useState("");
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const link = findLink(typed);
    if (!link) return setError("That doesn’t look like a link.");
    setError("");
    setGetting(true);
    try {
      const listing = await lookUp(link.url);
      const url = await productPicture(listing);
      const { signature, ...product } = listing;
      // Closed while it was being read: they have changed their mind.
      if (!open.current) return;
      onAdd({ key: uid(), kind: "product", url, product });
    } catch (err) {
      setError((err as Error).message);
    }
    setGetting(false);
  }

  return (
    <Sheet title="Paste a link" onClose={onClose}>
      <form className="stack" onSubmit={add}>
        <div className="in">
          <Icon name="link" size={20} />
          <input aria-label="Link to a product" inputMode="url" autoFocus maxLength={2000} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn" disabled={getting || !typed.trim()}>
          {getting ? "Reading the link…" : "Add"}
        </button>
        <p className="muted small">Links go to Channel3, which reads the product.</p>
      </form>
    </Sheet>
  );
}
