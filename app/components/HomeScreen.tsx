"use client";

import { useState } from "react";
import { cardSubtitle, DEFAULT_ROOMS, dueText, nextReminder } from "@/lib/home";
import { search } from "@/lib/search";
import type { AskResult, Home, HouseRecord } from "@/lib/types";
import { Answer, Find } from "./Find";
import GeminiNote from "./GeminiNote";
import Icon from "./Icon";
import Logo from "./Logo";
import { RecordImage } from "./Photo";

export interface Asked {
  question: string;
  loading: boolean;
  result?: AskResult;
  error?: string;
}

interface Props {
  home: Home;
  demo: boolean;
  /** Sign out, or leave the demo. */
  account: React.ReactNode;
  query: string;
  asked: Asked | null;
  filter: string;
  onFilter: (filter: string) => void;
  onQuery: (query: string) => void;
  onAsk: (question: string) => void;
  onOpen: (id: string) => void;
  onAdd: () => void;
  onTour: () => void;
  onMarkDone: (reminderId: string) => void;
  onReminders: () => void;
  onLeaveExample: () => void;
}

/** Offered in the example home so a live answer is one tap away. */
const EXAMPLE_QUESTION = "What should I do if my boiler stops?";

export default function HomeScreen(p: Props) {
  const { records, reminders } = p.home;
  const [confirming, setConfirming] = useState<string | null>(null);

  const used = new Set(records.map((r) => r.room).filter(Boolean));
  const rooms = [
    ...DEFAULT_ROOMS.filter((r) => used.has(r)),
    ...[...used].filter((r) => !DEFAULT_ROOMS.includes(r)),
  ];
  const active = p.filter === "Emergency" || rooms.includes(p.filter) ? p.filter : "All";
  const shown = records.filter((r) =>
    active === "All" ? true : active === "Emergency" ? r.kind === "utility" : r.room === active
  );
  const due = nextReminder(reminders);
  const dueRecord = due && records.find((r) => r.id === due.recordId);
  const query = p.query.trim();
  const hits = search(records, query);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur();
    if (query && (!hits.length || /^(how|why|what|can|should|when|who)\b/i.test(query))) p.onAsk(query);
  }

  return (
    <div className="screen home">
      <header className="top">
        <Logo />
        {(p.home.example || !!reminders.length || !!p.account) && (
          <div className="actions">
            {!!reminders.length && (
              <button className="iconbtn" aria-label="Reminders" onClick={p.onReminders}>
                <Icon name="bell" />
              </button>
            )}
            {/* One way out at a time: there isn't room on a phone for both. */}
            {p.home.example ? (
              <button className="textbtn" onClick={p.onLeaveExample}>Leave example</button>
            ) : (
              p.account
            )}
          </div>
        )}
        <form className="search" role="search" onSubmit={submit}>
          <Icon name="search" />
          <input
            aria-label="Find something or ask a question"
            placeholder="Find something or ask a question"
            enterKeyHint="search"
            value={p.query}
            onChange={(e) => p.onQuery(e.target.value)}
          />
          {p.query && (
            <button type="button" className="iconbtn" aria-label="Clear search" onClick={() => p.onQuery("")}>
              <Icon name="close" size={20} />
            </button>
          )}
        </form>
        <button className="btn topadd" onClick={p.onAdd}>
          <Icon name="camera" />
          Add a photo
        </button>
      </header>

      {query ? (
        <main className="column">
          {p.asked?.question === query ? (
            <Answer
              loading={p.asked.loading}
              error={p.asked.error}
              result={p.asked.result}
              records={records}
              example={p.home.example}
              onOpen={p.onOpen}
              onRetry={() => p.onAsk(query)}
            />
          ) : (
            <Find hits={hits} onOpen={p.onOpen} onAsk={() => p.onAsk(query)} />
          )}
        </main>
      ) : (
        <main className="browse">
          <div className="heading">
            <div>
              <h1>{p.home.example ? "Example home" : "Your home"}</h1>
              <p className="muted small">
                {p.home.example
                  ? "A made-up house to try. Your first photo replaces it."
                  : p.demo
                    ? "A demo home, kept only in this tab."
                    : "Saved only on this phone."}
              </p>
            </div>
            <button className="btn sec toptour" onClick={p.onTour}>
              <Icon name="video" />
              Tour my home
            </button>
          </div>
          {p.home.example && (
            <button
              className="chip try"
              onClick={() => {
                p.onQuery(EXAMPLE_QUESTION);
                p.onAsk(EXAMPLE_QUESTION);
              }}
            >
              <Icon name="spark" size={18} />
              Ask Gemini: what if my boiler stops?
            </button>
          )}
          <div className="tools">
            <div className="chipscroll">
              <nav className="chips" aria-label="Filter by room">
                {["All", "Emergency", ...rooms].map((room) => (
                  <button
                    key={room}
                    className={`chip ${active === room ? "on" : ""} ${room === "Emergency" ? "sos" : ""}`}
                    aria-pressed={active === room}
                    onClick={() => p.onFilter(room)}
                  >
                    {room === "Emergency" && <Icon name="warning" size={18} />}
                    {room}
                  </button>
                ))}
              </nav>
            </div>
            {due && (
              <div className="due">
                <Icon name="bell" />
                <button
                  className="duetext"
                  onClick={() => (dueRecord ? p.onOpen(dueRecord.id) : setConfirming(confirming ? null : due.id))}
                >
                  <b>{due.title}</b> <span>{dueText(due.due)}</span>
                </button>
                {confirming === due.id ? (
                  <button className="chip" onClick={() => { p.onMarkDone(due.id); setConfirming(null); }}>
                    Mark done
                  </button>
                ) : (
                  <Icon name="next" size={20} />
                )}
              </div>
            )}
          </div>

          {active === "Emergency" && (
            <p className="gas">
              Smell gas? Leave and call <a href="tel:0800111999">0800 111 999</a>.
            </p>
          )}
          {active === "Emergency" && !shown.length && (
            <p className="muted">Photograph your stopcock and fuse box.</p>
          )}
          <div className="grid">
            {shown.map((record) => (
              <Card key={record.id} record={record} onOpen={p.onOpen} />
            ))}
          </div>
          <GeminiNote />
        </main>
      )}

      <footer className="dock">
        <button className="btn" onClick={p.onAdd}>
          <Icon name="camera" />
          Add a photo
        </button>
        <button className="btn sec" onClick={p.onTour}>
          <Icon name="video" />
          Tour my home
        </button>
      </footer>
    </div>
  );
}

function Card({ record, onOpen }: { record: HouseRecord; onOpen: (id: string) => void }) {
  return (
    <button className="card" onClick={() => onOpen(record.id)}>
      <span className="ph">
        <RecordImage record={record} />
      </span>
      <span className="t">
        <span className="title">{record.name}</span>
        <span className="sub">{cardSubtitle(record)}</span>
      </span>
    </button>
  );
}
