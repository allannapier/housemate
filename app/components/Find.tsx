import { shortDate } from "@/lib/home";
import type { Hit } from "@/lib/search";
import { cardSubtitle } from "@/lib/home";
import type { AskResult, HouseRecord } from "@/lib/types";
import GeminiNote from "./GeminiNote";
import Icon from "./Icon";
import { FoundPhoto } from "./Photo";
import { RecordRows, Steps, URGENCY } from "./Rows";

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

export function Find({ hits, onOpen, onAsk }: { hits: Hit[]; onOpen: (id: string) => void; onAsk: () => void }) {
  if (!hits.length) {
    return (
      <>
        <p className="muted">Nothing saved matches that.</p>
        <button className="btn sec" onClick={onAsk}>
          <Icon name="chat" />
          Ask Housemate
        </button>
      </>
    );
  }
  const { record, item } = hits[0];
  const also = record.items.filter((i) => i.id !== item?.id).map((i) => lowerFirst(i.name));
  const others = [...new Set(hits.map((h) => h.record))].filter((r) => r !== record);
  const name = item?.name ?? record.name;

  return (
    <>
      <FoundPhoto key={record.id} record={record} box={item?.box} label={name} />
      <div>
        <h1>{name}</h1>
        <p className="where">
          <Icon name="pin" />
          <span>{record.location || "Location to confirm"}</span>
        </p>
        {record.photographed && (
          <p className="muted small when">Photographed {shortDate(record.photographed, true)}</p>
        )}
      </div>
      <div className="list">
        <button className="row cardrow" onClick={() => onOpen(record.id)}>
          <span>
            <b>{record.name}</b>
            <span className="muted small">
              {also.length ? `Also here: ${also.join(", ")}` : cardSubtitle(record)}
            </span>
          </span>
          <Icon name="next" />
        </button>
      </div>
      {!!others.length && (
        <div>
          <span className="l">Also found</span>
          <RecordRows records={others} onOpen={onOpen} />
        </div>
      )}
      <button className="textbtn" onClick={onAsk}>Ask Housemate instead</button>
    </>
  );
}

interface AnswerProps {
  loading: boolean;
  error?: string;
  result?: AskResult;
  records: HouseRecord[];
  example: boolean;
  onOpen: (id: string) => void;
  onRetry: () => void;
}

export function Answer({ loading, error, result, records, example, onOpen, onRetry }: AnswerProps) {
  if (loading) return <p className="muted" role="status">Gemini is thinking…</p>;
  if (error || !result) {
    return (
      <>
        <p className="error" role="alert">{error}</p>
        <button className="btn sec" onClick={onRetry}>Try again</button>
      </>
    );
  }
  const sources = records.filter((r) => result.sources.includes(r.id));
  return (
    <>
      <section className="answer" aria-live="polite">
        {result.urgency && <span className={`urgency ${result.urgency}`}>{URGENCY[result.urgency]}</span>}
        <h1>{result.title}</h1>
        <p>{result.answer}</p>
        {!!result.steps.length && <Steps steps={result.steps} />}
        {result.callPro && <p><b>Call a professional:</b> {result.callPro}</p>}
        {result.cost && <p><b>Rough cost (estimate):</b> {result.cost}</p>}
        {result.safety && (
          <div className="warn">
            <Icon name="warning" />
            <p>{result.safety}</p>
          </div>
        )}
        {result.demo ? (
          <p className="muted small">Sample answer. No Gemini key is set.</p>
        ) : (
          <GeminiNote>
            {example ? "Live answer by Gemini, using the made-up example home" : "Answered by Gemini from your home"}
          </GeminiNote>
        )}
      </section>
      {!!sources.length && (
        <div>
          <span className="l">From your home</span>
          <RecordRows records={sources} onOpen={onOpen} />
        </div>
      )}
    </>
  );
}
