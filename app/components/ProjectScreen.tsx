"use client";

import { useEffect, useRef, useState } from "react";
import { EXAMPLE_ID, exampleThumb } from "@/lib/example";
import type { Found } from "@/lib/gemini"; // types only: it is server code
import { itemPhoto } from "@/lib/photos";
import { findLink, lookUp, productPicture } from "@/lib/productLink";
import { itemsIn, MAX_ITEMS, MAX_REQUEST, shownVersion, titleOf, type Project } from "@/lib/projects";
import { uid } from "@/lib/types";
import { pictureUrl, type Attached, type Change } from "@/lib/useProjects";
import Compare from "./Compare";
import Composer from "./Composer";
import Icon from "./Icon";
import LinkSheet from "./LinkSheet";
import Logo from "./Logo";
import NameSheet from "./NameSheet";
import ShareSheet from "./ShareSheet";
import ShopSheet from "./ShopSheet";
import Sources from "./Sources";
import Thumb from "./Thumb";
import { PAID_LINK, priceOf } from "./money";
import { useUrl } from "./useUrl";

export type SheetName = "name" | "link" | "shop" | "share";

const IDEAS = ["Change the paint", "Add some plants", "Change the lighting", "Tidy it up"];

interface Props {
  project: Project;
  /** A change is being drawn. */
  busy: boolean;
  /** Gemini is still looking at the photo. */
  looking: boolean;
  error?: string;
  /** Search results that came with a version, by its id. */
  found: Record<string, Found>;
  sheet?: SheetName;
  /** What the shop sheet should search for straight away. */
  find?: string;
  onBack: () => void;
  onSheet: (sheet: SheetName, find?: string) => void;
  onCloseSheet: () => void;
  /** `retry` is a version to have another go at. */
  onRemodel: (change: Change, retry?: string) => Promise<boolean>;
  onUndo: () => void;
  onShow: (version: string) => void;
  onRename: (patch: Partial<Project>) => void;
  onDelete: () => void;
}

export default function ProjectScreen(p: Props) {
  const { project, busy } = p;
  const version = shownVersion(project);
  const number = version ? project.versions.indexOf(version) + 1 : 0;
  const fresh = !project.versions.length;
  const title = titleOf(project);
  const before = useUrl(project.photo);
  const after = useUrl(version);

  const [text, setText] = useState("");
  const [items, setItems] = useState<Attached[]>([]);
  const [problem, setProblem] = useState("");
  /** A linked product is being fetched, before it is drawn. */
  const [getting, setGetting] = useState(false);
  const drawing = busy || getting;
  // Read as it renders: this screen is only ever drawn in the browser.
  const wide = window.matchMedia("(min-width: 1000px)").matches;

  // Keep the version being looked at in sight along the strip.
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const on = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    const list = on?.closest("ul");
    if (on && list) list.scrollLeft = Math.max(0, on.offsetLeft + on.offsetWidth - list.clientWidth);
  }, [project.shown, project.versions.length]);

  /** Send a change. The box empties unless it failed or they have typed since. */
  async function run(change: Change, typed: string, sent: Attached[]) {
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (await p.onRemodel(change)) {
      setText((now) => (now.trim() === typed ? "" : now));
      setItems((now) => now.filter((i) => !sent.includes(i)));
    }
  }

  const titles = (chosen: Attached[]) => chosen.map((i) => (i.product ? `the ${i.product.title}` : "what’s in my picture")).join(" and ");

  async function modelIt() {
    const typed = text.trim();
    if (drawing || (!typed && !items.length)) return;
    setProblem("");
    const link = findLink(typed);
    if (!link) {
      const request = typed || `Add ${titles(items)}, replacing any like it`;
      return run({ request: request.slice(0, MAX_REQUEST), items }, typed, items);
    }
    setGetting(true);
    try {
      const listing = await lookUp(link.url);
      const url = await productPicture(listing);
      const { signature, ...product } = listing;
      tryProduct({ key: uid(), kind: "product", url, product });
    } catch (err) {
      setProblem((err as Error).message);
    }
    setGetting(false);
  }

  /**
   * Draw in a product, where the box says if it says anything. Words around a link in the box
   * are the change, with the link standing for the product.
   */
  function tryProduct(item: Attached) {
    const typed = text.trim();
    const link = findLink(typed);
    const words = link ? typed.replace(link.text, "").trim() : typed;
    const name = item.product!.title;
    const request = !words
      ? `Add the ${name}, replacing any like it`
      : link
        ? typed.replace(link.text, () => `the ${name}`)
        : `Add the ${name}: ${words}`;
    const chosen = [item, ...items].slice(0, MAX_ITEMS);
    run({ request: request.slice(0, MAX_REQUEST), items: chosen }, typed, items);
  }

  async function addPictures(files: File[]) {
    setProblem("");
    const added = await Promise.all(
      files.map(async (file): Promise<Attached | null> => {
        const url = await itemPhoto(file).catch(() => null);
        return url ? { key: uid(), kind: /screen ?shot/i.test(file.name) ? "screenshot" : "picture", url } : null;
      })
    );
    if (added.includes(null)) setProblem("Couldn’t open that picture.");
    setItems((now) => [...now, ...added.filter((a): a is Attached => !!a)].slice(0, MAX_ITEMS));
  }

  async function tryAgain() {
    if (!version || drawing) return;
    setProblem("");
    const chosen: Attached[] = [];
    for (const item of version.items) {
      const url = item.picture && (await pictureUrl(item.picture).catch(() => undefined));
      if (url) chosen.push({ key: uid(), kind: item.product ? "product" : "picture", url, product: item.product, picture: item.picture });
    }
    p.onRemodel({ request: version.request, items: chosen.slice(0, MAX_ITEMS) }, version.id);
  }

  const inDesign = version ? itemsIn(project, version.id) : [];
  const error = problem || p.error;

  /** An example of what to type, where there is room for one and it suits the photo. */
  function placeholder() {
    const what = project.what ?? "";
    if (fresh) return /car\b/.test(what) && !items.length ? "e.g. Paint it deep blue with black wheels" : "Describe a change…";
    // On a wide screen a heading already asks what next.
    if (!wide) return "What next?";
    return /room|kitchen/.test(what) ? "e.g. Add a wide oak coffee table" : "Describe a change…";
  }

  const composer = (
    <Composer
      text={text}
      onText={setText}
      items={items}
      onRemove={(key) => setItems((now) => now.filter((i) => i.key !== key))}
      onPictures={addPictures}
      onLink={() => p.onSheet("link")}
      onShops={() => p.onSheet("shop")}
      onSend={modelIt}
      busy={drawing}
      placeholder={placeholder()}
    />
  );

  return (
    <div className={`screen project ${fresh ? "fresh" : "result"}`}>
      <header className="bar">
        <Logo />
        <button className="back" aria-label="Back to projects" onClick={p.onBack}>
          <Icon name="back" />
          <span className="wide">Projects</span>
        </button>
        <div className="title">
          <h2>
            <button aria-label={`Rename or delete ${title}`} onClick={() => p.onSheet("name")}>
              {fresh && !items.length ? "New project" : title}
            </button>
          </h2>
          {(!fresh || !!items.length) && (
            <p>{version ? `Version ${number} of ${project.versions.length}` : "Editing the original"}</p>
          )}
        </div>
        {version ? (
          <button className="textbtn share" onClick={() => p.onSheet("share")}>
            <Icon name="share" size={18} />
            Share
          </button>
        ) : (
          <span className="share" aria-hidden />
        )}
      </header>

      <div className="stagebox">
        <div className="stage">
          {version && before && after ? (
            <Compare before={before} after={after} name={title} />
          ) : (
            <div className="compare">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {before && <img src={before} alt={`${title} before`} />}
            </div>
          )}
          {drawing && (
            <div className="reading" role="status">
              <span className="spinner" />
              {busy ? "Gemini is drawing your idea…" : "Getting the product…"}
            </div>
          )}
        </div>
        {version && (
          <div className="acts">
            <button className="chip" disabled={drawing} onClick={p.onUndo}>
              <Icon name="undo" size={18} />
              Undo
            </button>
            <button className="chip" disabled={drawing} onClick={tryAgain}>
              <Icon name="retry" size={18} />
              Try again
            </button>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </div>

      {fresh ? (
        <main>
          {items.length ? (
            <p className="muted small centred">Your words say what to change. Images and links show which one.</p>
          ) : (
            <>
              <div className="what">
                {p.looking ? (
                  <p role="status">Looking at your photo…</p>
                ) : (
                  <>
                    <Icon name="check" size={18} />
                    <p>{project.what ? <>Looks like <b>{project.what}</b></> : "What is this?"}</p>
                    <button className="textbtn" onClick={() => p.onSheet("name")}>
                      <Icon name="pencil" size={16} />
                      {project.what ? "Not right?" : "Name it"}
                    </button>
                  </>
                )}
              </div>
              <div>
                <h2>What would you change?</h2>
                <p className="muted small">Type it, show a picture, or paste a link. Or start with one of these.</p>
              </div>
              <div className="ideas" role="group" aria-label="Ideas">
                {(project.ideas?.length ? project.ideas : IDEAS).map((idea) => (
                  <button key={idea} className="chip" onClick={() => setText(idea)}>
                    {idea}
                  </button>
                ))}
              </div>
              <p className="muted small">Your photo and what you add go to Google.</p>
            </>
          )}
        </main>
      ) : (
        <>
          <nav className="versions" aria-label="Versions" ref={strip}>
            <h2 className="wide">Versions</h2>
            <ul>
              {[undefined, ...project.versions].map((v, i) => (
                <li key={v?.id ?? "original"}>
                  <button className="ver" aria-pressed={project.shown === (v?.id ?? "")} onClick={() => p.onShow(v?.id ?? "")}>
                    <Thumb className="art" picture={v ?? project.photo} />
                    <span className="vt">
                      <b>{v?.name ?? "Original"}</b>
                      <span className="wide muted small">{v ? `Version ${i}` : "Your photo"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <section className="things" aria-label="In this design">
            {version ? (
              <>
                <h2>In this design</h2>
                <ul className="list">
                  {inDesign.map((item, i) => (
                    <li className="item" key={`${item.version.id}-${i}`}>
                      {item.product ? (
                        <span className="th">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={item.product.image} alt="" referrerPolicy="no-referrer" />
                        </span>
                      ) : (
                        <Thumb
                          className="th"
                          picture={
                            item.picture ??
                            (project.id === EXAMPLE_ID && exampleThumb(item.name)
                              ? { id: "ex-thumb", url: exampleThumb(item.name) }
                              : item.version)
                          }
                        />
                      )}
                      <div>
                        <b>{item.name}</b>
                        <span className="muted">
                          {item.product
                            ? [priceOf(item.product), item.product.shop].filter(Boolean).join(" · ")
                            : item.picture
                              ? "From your picture"
                              : "From your description"}
                        </span>
                      </div>
                      {item.product?.url ? (
                        <a
                          className="textbtn"
                          href={item.product.url}
                          aria-label={`${item.product.price === undefined ? "View" : "Buy"} ${item.name} at ${item.product.shop}`}
                          {...PAID_LINK}
                        >
                          {item.product.price === undefined ? "View" : "Buy"} ↗
                        </a>
                      ) : (
                        <button className="textbtn" aria-label={`Find ${item.name}`} onClick={() => p.onSheet("shop", item.name)}>
                          Find ↗
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="muted small">
                  We may earn a commission <span className="longnote">when you buy through</span>
                  <span className="shortnote">on</span> links.
                </p>
                {p.found[version.id] && <Sources {...p.found[version.id]} />}
              </>
            ) : (
              <p className="muted small">This is your photo as you took it. Pick a version to compare, or describe a new change.</p>
            )}
          </section>
        </>
      )}

      <footer className="dock">
        {!fresh && <h2 className="wide">What next?</h2>}
        {composer}
      </footer>

      {p.sheet === "name" && (
        <NameSheet
          project={project}
          onSave={(patch) => {
            p.onRename(patch);
            p.onCloseSheet();
          }}
          onDelete={p.onDelete}
          onClose={p.onCloseSheet}
        />
      )}
      {p.sheet === "link" && (
        <LinkSheet
          onAdd={(item) => {
            setItems((now) => [...now, item].slice(0, MAX_ITEMS));
            p.onCloseSheet();
          }}
          onClose={p.onCloseSheet}
        />
      )}
      {p.sheet === "shop" && (
        <ShopSheet
          find={p.find}
          busy={drawing}
          onTry={(item) => {
            p.onCloseSheet();
            tryProduct(item);
          }}
          onClose={p.onCloseSheet}
        />
      )}
      {p.sheet === "share" && version && <ShareSheet project={project} onClose={p.onCloseSheet} />}
    </div>
  );
}
