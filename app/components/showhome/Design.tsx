"use client";

import { useRef, useState } from "react";
import { download, fileName, renderPhoto } from "@/lib/exportImage";
import type { Found } from "@/lib/gemini"; // types only: it is server code
import { itemPhoto } from "@/lib/photos";
import { findLink, lookUp, productPicture } from "@/lib/productLink";
import { chosenShot, cleanedOf, MAX_ITEMS, type Product, type Room } from "@/lib/shoot";
import Icon from "../Icon";
import Sources from "../Sources";
import BeforeAfter from "./BeforeAfter";
import Shop, { COMMISSION, PAID_LINK, priceOf } from "./Shop";
import { useUrl } from "./useUrl";

const IDEAS = [
  { label: "New sofa", text: "Replace the sofa with a dark green velvet one" },
  { label: "Paint walls", text: "Paint the walls sage green" },
  { label: "New floor", text: "Lay light oak flooring" },
  { label: "Extension", text: "Add a single-storey rear extension with wide glass doors" },
];

interface Props {
  room: Room;
  /** A change to this photo is being made. */
  busy: boolean;
  error?: string;
  /** Search results that came with a design, by its id. */
  found: Record<string, Found>;
  /** `again` replaces the last change with another go at it. */
  onChange: (request: string, items: string[], again?: boolean, product?: Product) => Promise<boolean>;
  onUndo: () => void;
  onBack: () => void;
}

export default function Design({ room, busy, error, found, onChange, onUndo, onBack }: Props) {
  const shot = chosenShot(room);
  const designs = shot.designs ?? [];
  const latest = designs.at(-1);
  // Against the tidied picture where there is one, so the slider shows only the changes.
  const before = useUrl(cleanedOf(room) ?? shot);
  const after = useUrl(latest);
  const name = room.name || "Room";

  const [request, setRequest] = useState("");
  const [items, setItems] = useState<string[]>([]);
  const [problem, setProblem] = useState("");
  /** A linked product is being fetched, before it is drawn. */
  const [getting, setGetting] = useState(false);
  const link = findLink(request);
  /** What was last sent from here, for another go at it. */
  const last = useRef<{ request: string; items: string[]; product?: Product } | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  /** `typed` is what was in the box, which empties unless it failed or they have typed since. */
  async function send(sent: NonNullable<typeof last.current>, typed: string) {
    last.current = sent;
    if (await onChange(sent.request, sent.items, false, sent.product)) {
      setRequest((now) => (now.trim() === typed ? "" : now));
      setItems((now) => (now === sent.items ? [] : now));
    }
  }

  /**
   * Draw in a product, where the box says if it says anything. Words around a link in the box
   * are the change, with the link standing for the product.
   */
  function tryProduct(picture: string, product: Product) {
    const typed = request.trim();
    const words = link ? typed.replace(link.text, "").trim() : typed;
    const change = !words
      ? `Put the ${product.title} in the room, replacing any like it`
      : link
        ? typed.replace(link.text, () => `the ${product.title}`)
        : `Put the ${product.title} in the room: ${words}`;
    stage.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    send({ request: change.slice(0, 300), items: [picture], product }, typed);
  }

  async function show() {
    setProblem("");
    if (!link) return send({ request: request.trim(), items }, request.trim());
    setGetting(true);
    try {
      const listing = await lookUp(link.url);
      const picture = await productPicture(listing);
      const { signature, ...product } = listing;
      tryProduct(picture, product);
    } catch (err) {
      setProblem((err as Error).message);
    }
    setGetting(false);
  }

  async function addItems(files: File[]) {
    setProblem("");
    const added = await Promise.all(files.map((f) => itemPhoto(f).catch(() => null)));
    if (added.includes(null)) setProblem("Couldn’t open that picture.");
    setItems((now) => [...now, ...added.filter((a): a is string => !!a)].slice(0, MAX_ITEMS));
  }

  async function savePicture() {
    setProblem("");
    try {
      const bytes = await renderPhoto(after!, { mark: "Design idea", aiStaged: true });
      download([new File([bytes], fileName(1, name, "design idea"), { type: "image/jpeg" })]);
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  const again = latest && last.current?.request === latest.request ? last.current : null;

  return (
    <div className="screen">
      <header className="bar tight">
        <button className="iconbtn" aria-label="Back" onClick={onBack}>
          <Icon name="back" />
        </button>
        <h2>Remodel {name}</h2>
        <span className="iconbtn" aria-hidden />
      </header>
      <main>
        <div className="stage" ref={stage}>
          {before && after ? (
            <BeforeAfter before={before} after={after} name={name} mark="Design idea" />
          ) : (
            <div className="compare">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {before && <img src={before} alt={`${name} before`} />}
            </div>
          )}
          {(busy || getting) && (
            <div className="reading" role="status">
              <span className="spinner" />
              {busy ? "Gemini is drawing your idea…" : "Getting the product…"}
            </div>
          )}
        </div>

        {latest && (
          <>
            <ol className="changes muted small" aria-label="Changes">
              {designs.map((d) => (
                <li key={d.id}>
                  {d.request}
                  {d.product && (
                    <a href={d.product.url} {...PAID_LINK}>
                      {d.product.price === undefined ? "View it" : `Buy it: ${priceOf(d.product)}`} at {d.product.shop} ↗
                    </a>
                  )}
                </li>
              ))}
            </ol>
            {designs.some((d) => d.product) && <p className="muted small">{COMMISSION}</p>}
            <div className="wrapchips">
              <button className="chip" disabled={busy || getting} onClick={onUndo}>Undo</button>
              {again && (
                <button className="chip" disabled={busy || getting} onClick={() => onChange(again.request, again.items, true, again.product)}>
                  Try again
                </button>
              )}
              <button className="chip" disabled={!after} onClick={savePicture}>Save picture</button>
            </div>
            {found[latest.id] && <Sources {...found[latest.id]} />}
          </>
        )}
        {(error || problem) && <p className="error" role="alert">{error || problem}</p>}

        <div>
          <label className="l" htmlFor="change">{latest ? "What next?" : "What would you change?"}</label>
          <textarea
            id="change"
            className="in"
            placeholder="e.g. Add a grey corner sofa under the window"
            value={request}
            // A change is kept short, but a link to a product can be very long.
            onChange={(e) => setRequest(e.target.value.slice(0, findLink(e.target.value) ? 2000 : 300))}
          />
        </div>
        <div className="wrapchips" role="group" aria-label="Ideas">
          {IDEAS.map((idea) => (
            <button key={idea.label} className="chip try" onClick={() => setRequest(idea.text)}>
              {idea.label}
            </button>
          ))}
        </div>

        <Shop busy={busy || getting} onTry={tryProduct} />

        <div>
          <p className="l">Or add a picture of one</p>
          <div className="shots wrap">
            {items.map((url, i) => (
              <button
                key={i}
                className="shot"
                aria-label={`Remove item picture ${i + 1}`}
                onClick={() => setItems(items.filter((_, n) => n !== i))}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="cover" src={url} alt="" />
              </button>
            ))}
            {items.length < MAX_ITEMS && (
              <label className="chip filebtn">
                <Icon name="camera" size={18} />
                Photo or screenshot
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  aria-label="Add a picture of the item"
                  onChange={(e) => {
                    const files = [...(e.target.files ?? [])];
                    if (files.length) addItems(files);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
        </div>
        <p className="muted small">
          A design idea, not how the home is, so it stays out of your listing. This photo and what you add go to Google. Shop searches and links go to Channel3.
        </p>
      </main>
      <footer className="dock">
        <button className="btn" disabled={busy || getting || !request.trim()} onClick={show}>
          <Icon name="spark" />
          Show me
        </button>
      </footer>
    </div>
  );
}
