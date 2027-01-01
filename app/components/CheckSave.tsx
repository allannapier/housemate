"use client";

import { uid, type AnalyseResult, type HouseRecord, type Item } from "@/lib/types";
import Icon from "./Icon";

export type Other = AnalyseResult["others"][number] & { id: string };

/** What is on the Check and save screen, before it joins the house. */
export interface Draft {
  /** The record with its items as editable rows. */
  record: HouseRecord;
  others: Other[];
  reminders: AnalyseResult["reminders"];
  isNew: boolean;
  demo: boolean;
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
  const { record, others, isNew } = draft;
  const count = record.items.length + others.length;
  const set = (patch: Partial<HouseRecord>) => onChange({ ...draft, record: { ...record, ...patch } });
  const setItem = (id: string, patch: Partial<Item>) =>
    set({ items: record.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  const heading = !count ? "Things here" : `${isNew ? "Gemini found " : ""}${count} ${count === 1 ? "thing" : "things"}`;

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
        {record.issues?.map((issue) => (
          <div className="warn" key={issue.title}>
            <Icon name="warning" />
            <p>{issue.title}. {issue.advice}</p>
          </div>
        ))}
        <div>
          <label className="l" htmlFor="name">Name</label>
          <input className="in" id="name" value={record.name} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div>
          <label className="l" htmlFor="where">Where it is</label>
          <input className="in" id="where" value={record.location} onChange={(e) => set({ location: e.target.value })} />
        </div>
        {record.kind === "appliance" && (
          <div>
            <label className="l" htmlFor="model">Make and model</label>
            <input
              className="in"
              id="model"
              value={[record.brand, record.model].filter(Boolean).join(" ")}
              onChange={(e) => set({ brand: undefined, model: e.target.value })}
            />
          </div>
        )}
        <div>
          <span className="l">{heading}</span>
          <div className="list">
            {record.items.map((item) => (
              <div className="row" key={item.id}>
                <input
                  aria-label="Item name"
                  value={item.name}
                  autoFocus={!item.name}
                  onChange={(e) => setItem(item.id, { name: e.target.value })}
                />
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
                <input
                  aria-label="Item name"
                  value={other.name}
                  onChange={(e) =>
                    onChange({ ...draft, others: others.map((o) => (o.id === other.id ? { ...o, name: e.target.value } : o)) })
                  }
                />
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
        {!!record.steps?.length && (
          <div>
            <span className="l">If it stops working</span>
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
