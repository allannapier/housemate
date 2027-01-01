"use client";

import { useState } from "react";
import { shortDate, today } from "@/lib/home";
import type { HouseRecord, Lookup } from "@/lib/types";
import Icon from "./Icon";
import { usePhotoUrl } from "./Photo";

interface Props {
  record: HouseRecord;
  /** The example home can be searched, but not changed. */
  canKeep: boolean;
  onKeep: (web: HouseRecord["web"]) => void;
}

function request(record: HouseRecord, photoUrl?: string) {
  // Bundled example artwork is not a photo of anything, so only real ones go.
  const photo = record.photoId ? photoUrl?.match(/^data:(image\/\w+);base64,(.+)$/) : null;
  return {
    name: record.name,
    brand: record.brand,
    model: record.model,
    facts: [...(record.readings ?? []), ...(record.details ?? [])].map((f) => `${f.label}: ${f.value}`),
    ...(photo ? { mimeType: photo[1], imageBase64: photo[2] } : {}),
  };
}

export default function LookUp({ record, canKeep, onKeep }: Props) {
  const photoUrl = usePhotoUrl(record);
  const [found, setFound] = useState<Lookup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shown = found ?? record.web;

  async function search() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request(record, photoUrl)),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok && data?.text) setFound(data as Lookup);
    else setError(data?.error ?? "Couldn’t search just now. Please try again.");
    setBusy(false);
  }

  if (!shown) {
    return (
      <div className="web">
        <button className="btn sec" onClick={search} disabled={busy || (!!record.photoId && !photoUrl)}>
          <Icon name="search" />
          {busy ? "Searching the web…" : "Look it up online"}
        </button>
        <p className="muted small centred">
          Sends {record.photoId ? "this photo and what was read from it" : "the make and model"} to Gemini and Google Search.
        </p>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    );
  }

  return (
    <section className="web" aria-label="From the web">
      <h2>{found || !record.web ? "From the web" : `From the web, ${shortDate(record.web.at)}`}</h2>
      {!shown.searched && <p className="muted small">Gemini didn’t search for this one, so check it.</p>}
      <div className="list">
        <p className="prose">{shown.text}</p>
      </div>
      {!!shown.sources.length && (
        <div className="sources">
          {shown.sources.map((s) => (
            <a key={s.url} href={s.url} target="_blank" rel="noreferrer">{s.title || "Source"}</a>
          ))}
        </div>
      )}
      {shown.suggestions && (
        // No scripts; links open in a new tab.
        <iframe
          className="suggestions"
          title="Google Search suggestions"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          srcDoc={`<base target="_blank">${shown.suggestions}`}
        />
      )}
      {canKeep && found && (
        <button
          className="btn sec"
          onClick={() => {
            onKeep({ ...found, at: today() });
            setFound(null);
          }}
        >
          <Icon name="check" />
          Keep on this card
        </button>
      )}
      {canKeep && !found && (
        <button className="textbtn" onClick={() => onKeep(undefined)}>Remove</button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
