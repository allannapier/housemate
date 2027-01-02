"use client";

import { useState } from "react";
import { disclosure, listingFacts, PURPOSES, type ListingCopy, type Purpose } from "@/lib/listing";
import type { HouseRecord } from "@/lib/types";
import GeminiNote from "../GeminiNote";
import Icon from "../Icon";
import { CopyButton, Photos } from "./Exports";
import type { RoomPictures } from "./usePictures";

export interface ListingDraft {
  purpose: Purpose;
  extra: string;
  /** With what it was written for, so words for other rooms aren't shown. */
  copy?: ListingCopy & { of: string };
}

interface Props {
  pictures: RoomPictures[] | null;
  records: HouseRecord[];
  draft: ListingDraft;
  onDraft: (change: (draft: ListingDraft) => ListingDraft) => void;
  onBack: () => void;
}

function Section({ title, text }: { title: string; text: string }) {
  return (
    <section className="copy" aria-label={title}>
      <div className="copyhead">
        <h2>{title}</h2>
        <CopyButton text={text} what={title.toLowerCase()} />
      </div>
      <p className="prose">{text}</p>
    </section>
  );
}

export default function Listing({ pictures, records, draft, onDraft, onBack }: Props) {
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mark, setMark] = useState(true);
  const signature = JSON.stringify([draft.purpose, pictures?.map((p) => p.name)]);
  const copy = draft.copy?.of === signature ? draft.copy : undefined;
  const plain = pictures?.filter((p) => !p.after).length ?? 0;
  const cleaned = !!pictures?.some((p) => p.mark === "AI-staged");
  const about = disclosure(cleaned, !!pictures?.some((p) => p.staged && p.mark === "AI-staged"));

  async function write() {
    if (!pictures) return;
    setWriting(true);
    setError(null);
    const res = await fetch("/api/listing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(listingFacts(draft.purpose, pictures.map((p) => p.name), records, draft.extra)),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok && data?.title) onDraft((d) => ({ ...d, copy: { ...(data as ListingCopy), of: signature } }));
    else setError(data?.error ?? "Couldn’t write the listing. Please try again.");
    setWriting(false);
  }

  return (
    <div className="screen">
      <header className="bar tight">
        <button className="iconbtn" aria-label="Back" onClick={onBack}>
          <Icon name="back" />
        </button>
        <h2>Listing pack</h2>
        <span className="iconbtn" aria-hidden />
      </header>
      <main>
        {plain > 0 && (
          <p className="tip">
            {plain === 1 ? "1 room isn’t cleaned yet, so its photo is as taken." : `${plain} rooms aren’t cleaned yet, so their photos are as taken.`}
          </p>
        )}
        <div className="wrapchips" role="group" aria-label="What the listing is for">
          {PURPOSES.map((o) => (
            <button
              key={o.id}
              className={`chip ${draft.purpose === o.id ? "on" : ""}`}
              aria-pressed={draft.purpose === o.id}
              onClick={() => onDraft((d) => ({ ...d, purpose: o.id }))}
            >
              {o.label}
            </button>
          ))}
        </div>
        <label>
          <span className="l">Anything to mention? <span className="optional muted">Optional</span></span>
          <textarea
            className="in"
            maxLength={600}
            placeholder="1 double bed, parking, near the station"
            value={draft.extra}
            onChange={(e) => onDraft((d) => ({ ...d, extra: e.target.value }))}
          />
        </label>
        <button className={`btn ${copy ? "sec" : ""}`} disabled={!pictures || writing} onClick={write}>
          <Icon name="spark" />
          {writing ? "Gemini is writing…" : copy ? "Write again" : "Write listing"}
        </button>
        <p className="muted small">Writing sends room and appliance names, and your note, to Google.</p>
        {error && <p className="error" role="alert">{error}</p>}

        {copy && (
          <>
            {copy.demo && <p className="tip">A sample, not written by Gemini: no key is set.</p>}
            <Section title="Title" text={copy.title} />
            <Section title="Description" text={copy.description} />
            {!!copy.amenities.length && <Section title="Amenities" text={copy.amenities.join("\n")} />}
            {!!copy.sleeping.length && (
              <Section
                title={draft.purpose === "airbnb" ? "Sleeping arrangements" : "Bedrooms"}
                text={copy.sleeping.join("\n")}
              />
            )}
          </>
        )}
        {about && <Section title="About the photos" text={about} />}

        <h2>Photos, in room order</h2>
        {cleaned && (
          <label className="check">
            <input type="checkbox" checked={mark} onChange={(e) => setMark(e.target.checked)} />
            AI-staged mark in the corner
          </label>
        )}
        {pictures && <Photos pictures={pictures} mark={mark} />}
        {copy && !copy.demo && <GeminiNote>Words by Gemini: check them before you post</GeminiNote>}
      </main>
    </div>
  );
}
