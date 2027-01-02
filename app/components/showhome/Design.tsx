"use client";

import { useRef, useState } from "react";
import { download, fileName, renderPhoto } from "@/lib/exportImage";
import type { Found } from "@/lib/gemini"; // types only: it is server code
import { itemPhoto } from "@/lib/photos";
import { chosenShot, cleanedOf, MAX_ITEMS, type Room } from "@/lib/shoot";
import Icon from "../Icon";
import Sources from "../Sources";
import BeforeAfter from "./BeforeAfter";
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
  onChange: (request: string, items: string[], again?: boolean) => Promise<boolean>;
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
  /** What was last sent from here, for another go at it. */
  const last = useRef<{ request: string; items: string[] } | null>(null);

  async function show() {
    const sent = { request: request.trim(), items };
    last.current = sent;
    // The box empties for the next change, unless it failed or they have typed since.
    if (await onChange(sent.request, sent.items)) {
      setRequest((now) => (now.trim() === sent.request ? "" : now));
      setItems((now) => (now === sent.items ? [] : now));
    }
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
        <div className="stage">
          {before && after ? (
            <BeforeAfter before={before} after={after} name={name} mark="Design idea" />
          ) : (
            <div className="compare">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {before && <img src={before} alt={`${name} before`} />}
            </div>
          )}
          {busy && (
            <div className="reading" role="status">
              <span className="spinner" />
              Gemini is drawing your idea…
            </div>
          )}
        </div>

        {latest && (
          <>
            <ol className="changes muted small" aria-label="Changes">
              {designs.map((d) => (
                <li key={d.id}>{d.request}</li>
              ))}
            </ol>
            <div className="wrapchips">
              <button className="chip" disabled={busy} onClick={onUndo}>Undo</button>
              {again && (
                <button className="chip" disabled={busy} onClick={() => onChange(again.request, again.items, true)}>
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
            maxLength={300}
            placeholder="e.g. Add a grey corner sofa under the window"
            value={request}
            onChange={(e) => setRequest(e.target.value)}
          />
        </div>
        <div className="wrapchips" role="group" aria-label="Ideas">
          {IDEAS.map((idea) => (
            <button key={idea.label} className="chip try" onClick={() => setRequest(idea.text)}>
              {idea.label}
            </button>
          ))}
        </div>

        <div>
          <p className="l">Want an exact one? Add its picture</p>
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
            {request.trim() && (
              <a
                className="textbtn shoplink"
                href={`https://www.google.com/search?tbm=shop&q=${encodeURIComponent(request.trim())}`}
                target="_blank"
                rel="noreferrer nofollow"
              >
                Find it in shops ↗
              </a>
            )}
          </div>
        </div>
        <p className="muted small">
          A design idea, not how the home is, so it stays out of your listing. This photo and what you add go to Google.
        </p>
      </main>
      <footer className="dock">
        <button className="btn" disabled={busy || !request.trim()} onClick={show}>
          <Icon name="spark" />
          Show me
        </button>
      </footer>
    </div>
  );
}
