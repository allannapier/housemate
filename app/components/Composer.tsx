"use client";

import { useRef } from "react";
import { findLink } from "@/lib/productLink";
import { MAX_ITEMS, MAX_REQUEST } from "@/lib/projects";
import type { Attached } from "@/lib/useProjects";
import Icon from "./Icon";
import { priceOf } from "./money";

const LABELS = { picture: "Your picture", screenshot: "Your screenshot" };

const titleOfItem = (item: Attached) => item.product?.title ?? LABELS[item.kind === "screenshot" ? "screenshot" : "picture"];

interface Props {
  text: string;
  onText: (text: string) => void;
  /** Pictures and products attached to this change. */
  items: Attached[];
  onRemove: (key: string) => void;
  onPictures: (files: File[]) => void;
  onLink: () => void;
  onShops: () => void;
  onSend: () => void;
  /** A change is on its way. */
  busy: boolean;
  placeholder: string;
}

export default function Composer(p: Props) {
  const box = useRef<HTMLTextAreaElement>(null);
  const full = p.items.length >= MAX_ITEMS;
  return (
    <form
      className={`composer ${p.items.length ? "with" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        // With nothing to send, the tap goes to the box.
        if (!p.text.trim() && !p.items.length) box.current?.focus();
        else p.onSend();
      }}
    >
      {p.items.map((item) => (
        <div className="ref" key={item.key}>
          <span className="th">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.url} alt="" />
          </span>
          <div>
            <b>{titleOfItem(item)}</b>
            <span className="muted">
              {item.product
                ? [priceOf(item.product), item.product.shop].filter(Boolean).join(" · ")
                : "The item to use"}
            </span>
          </div>
          <button type="button" className="iconbtn muted" aria-label={`Remove ${titleOfItem(item)}`} onClick={() => p.onRemove(item.key)}>
            <Icon name="close" size={18} />
          </button>
        </div>
      ))}
      <textarea
        ref={box}
        aria-label="Describe a change"
        placeholder={p.placeholder}
        value={p.text}
        // A change is kept short, but a link to a product can be very long.
        onChange={(e) => p.onText(e.target.value.slice(0, findLink(e.target.value) ? 2000 : MAX_REQUEST))}
      />
      <div className="tools">
        <label className={`tool filebtn ${full ? "off" : ""}`}>
          <Icon name="image" size={18} />
          Image
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={full}
            aria-label="Add a picture of the item"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              if (files.length) p.onPictures(files);
              e.target.value = "";
            }}
          />
        </label>
        <button type="button" className="tool" disabled={full} onClick={p.onLink}>
          <Icon name="link" size={18} />
          Link
        </button>
        <button type="button" className="tool" disabled={p.busy} onClick={p.onShops}>
          <Icon name="bag" size={18} />
          Shops
        </button>
        <button className="go" disabled={p.busy}>
          Model it
        </button>
      </div>
    </form>
  );
}
