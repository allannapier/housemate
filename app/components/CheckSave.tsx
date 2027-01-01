"use client";

import { shortDate } from "@/lib/home";
import { uid, type AnalyseResult, type Confidence, type Fact, type HouseRecord, type Item } from "@/lib/types";
import Icon from "./Icon";
import { Issues } from "./Rows";

export type Other = AnalyseResult["others"][number] & { id: string };

/** What is on the Check and save screen, before it joins the house. */
export interface Draft {
  /** The record with its items as editable rows. */
  record: HouseRecord;
  others: Other[];
  reminders: AnalyseResult["reminders"];
  isNew: boolean;
  demo: boolean;
  confidence?: Confidence;
  photoTip?: string;
}

interface Props {
  draft: Draft;
  photoUrl?: string;
  error: string | null;
  saving: boolean;
  onChange: (draft: Draft) => void;
  onBack: () => void;
  onSave: () => void;
  onDelete: () => void;
}

export default function CheckSave({ draft, photoUrl, error, saving, onChange, onBack, onSave, onDelete }: Props) {
  const { record, others, reminders, isNew } = draft;
  const count = record.items.length + others.length;
  const set = (patch: Partial<HouseRecord>) => onChange({ ...draft, record: { ...record, ...patch } });
  const setItem = (id: string, patch: Partial<Item>) =>
    set({ items: record.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  const heading = !count ? "Things here" : `${isNew ? "Gemini found " : ""}${count} ${count === 1 ? "thing" : "things"}`;
  const hasModel = record.kind === "appliance" || !!(record.brand || record.model);

  function facts(key: "readings" | "details", title: string) {
    const list = record[key];
    if (!list?.length) return null;
    // Anything the person has typed counts as checked.
    const edit = (at: number, patch: Partial<Fact>) =>
      set({ [key]: list.map((f, i) => (i === at ? { ...f, ...patch, confidence: "high" } : f)) });
    return (
      <div>
        <span className="l">{title}</span>
        <div className="list">
          {list.map((fact, at) => (
            <div className="row" key={at}>
              <label className="fact">
                <span className="muted small">
                  {fact.label}
                  {fact.confidence && fact.confidence !== "high" && <span className="unsure">Check this</span>}
                </span>
                <input value={fact.value} onChange={(e) => edit(at, { value: e.target.value })} />
              </label>
              <button
                className="iconbtn muted"
                aria-label={`Remove ${fact.label}`}
                onClick={() => set({ [key]: list.filter((_, i) => i !== at) })}
              >
                <Icon name="close" size={20} />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <header className="bar tight">
        <button className="iconbtn" aria-label="Back" onClick={onBack}>
          <Icon name="back" />
        </button>
        <h2>{isNew ? "Check and save" : "Edit"}</h2>
        <span style={{ width: 44 }} />
      </header>
      <main>
        {photoUrl && (
          <div className="photo short">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="cover" src={photoUrl} alt="Your photo" />
          </div>
        )}
        {draft.demo && <p className="muted small">Sample data, not read from your photo.</p>}
        {draft.confidence === "low" && (
          <p className="muted small">Gemini isn’t sure about this one. Please check it.</p>
        )}
        {draft.photoTip && (
          <div className="tip">
            <Icon name="camera" size={20} />
            <p>{draft.photoTip}</p>
          </div>
        )}
        <Issues issues={record.issues ?? []} />
        <div>
          <label className="l" htmlFor="name">Name</label>
          <input className="in" id="name" value={record.name} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div>
          <label className="l" htmlFor="where">Where it is</label>
          <input className="in" id="where" value={record.location} onChange={(e) => set({ location: e.target.value })} />
        </div>
        {hasModel && (
          <div>
            <label className="l" htmlFor="model">Make and model</label>
            <input
              className="in"
              id="model"
              value={[record.brand, record.model].filter(Boolean).join(" ")}
              onChange={(e) => set({ brand: undefined, model: e.target.value, web: undefined })}
            />
            {record.model?.includes("?") && (
              <p className="muted small">“?” marks a character Gemini couldn’t read.</p>
            )}
          </div>
        )}
        {facts("readings", isNew ? "Gemini read" : "Read from the photo")}
        {facts("details", "Details")}
        {(record.kind === "place" || count > 0) && (
          <div>
            <span className="l">{heading}</span>
            <div className="list">
              {record.items.map((item) => (
                <div className="row" key={item.id}>
                  <div className="fact">
                    <input
                      aria-label="Item name"
                      value={item.name}
                      autoFocus={!item.name}
                      onChange={(e) => setItem(item.id, { name: e.target.value })}
                    />
                    {item.detail && <span className="muted small">{item.detail}</span>}
                  </div>
                  <button
                    className="iconbtn muted"
                    aria-label={`Remove ${item.name || "item"}`}
                    onClick={() => set({ items: record.items.filter((i) => i.id !== item.id) })}
                  >
                    <Icon name="close" size={20} />
                  </button>
                </div>
              ))}
              {others.map((other) => (
                <div className="row" key={other.id}>
                  <div className="fact">
                    <input
                      aria-label="Item name"
                      value={other.name}
                      onChange={(e) =>
                        onChange({ ...draft, others: others.map((o) => (o.id === other.id ? { ...o, name: e.target.value } : o)) })
                      }
                    />
                    {(other.brand || other.model) && (
                      <span className="muted small">{[other.brand, other.model].filter(Boolean).join(" ")}</span>
                    )}
                  </div>
                  <button
                    className="iconbtn muted"
                    aria-label={`Remove ${other.name}`}
                    onClick={() => onChange({ ...draft, others: others.filter((o) => o.id !== other.id) })}
                  >
                    <Icon name="close" size={20} />
                  </button>
                </div>
              ))}
              <div className="row">
                <button className="textbtn addrow" onClick={() => set({ items: [...record.items, { id: uid(), name: "" }] })}>
                  <Icon name="plus" size={20} />
                  {isNew ? "Add something it missed" : "Add something"}
                </button>
              </div>
            </div>
          </div>
        )}
        {!!record.steps?.length && (
          <div>
            <span className="l">{record.stepsGeneral || !record.model ? "General steps" : "If it stops working"}</span>
            <ol className="list">
              {record.steps.map((step, i) => (
                <li className="row step" key={i}>
                  <span className="n">{i + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        {!!reminders.length && (
          <div>
            <span className="l">Remind me</span>
            <div className="list">
              {reminders.map((r, at) => (
                <div className="row" key={at}>
                  <div className="fact">
                    <span>{r.title}</span>
                    <span className="muted small">{shortDate(r.due, true)}</span>
                  </div>
                  <button
                    className="iconbtn muted"
                    aria-label={`Remove reminder ${r.title}`}
                    onClick={() => onChange({ ...draft, reminders: reminders.filter((_, i) => i !== at) })}
                  >
                    <Icon name="close" size={20} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        {!isNew && (
          <button className="textbtn danger" onClick={onDelete}>Delete</button>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </main>
      <footer className="dock">
        <button className="btn" onClick={onSave} disabled={saving || !record.name.trim()}>
          <Icon name="check" />
          Save
        </button>
      </footer>
    </div>
  );
}
