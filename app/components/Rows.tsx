import type { Fact, HouseRecord, Issue, Urgency } from "@/lib/types";
import Icon from "./Icon";
import { RecordImage } from "./Photo";

/** A tappable list of records with thumbnails. */
export function RecordRows({ records, onOpen }: { records: HouseRecord[]; onOpen: (id: string) => void }) {
  return (
    <div className="list">
      {records.map((record) => (
        <button className="row thumbrow" key={record.id} onClick={() => onOpen(record.id)}>
          <span className="thumb">
            <RecordImage record={record} />
          </span>
          <span>
            <b>{record.name}</b>
            <span className="muted small">{record.location}</span>
          </span>
          <Icon name="next" />
        </button>
      ))}
    </div>
  );
}

export function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="list">
      {steps.map((step, i) => (
        <li className="row step" key={i}>
          <span className="n">{i + 1}</span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}

export const URGENCY: Record<Urgency, string> = {
  urgent: "Urgent",
  professional: "Needs a professional",
  diy: "You can fix this",
  monitor: "Keep an eye on it",
};

export function Issues({ issues }: { issues: Issue[] }) {
  return issues.map((issue) => (
    <div className="warn" key={issue.title}>
      <Icon name="warning" />
      <div>
        <p>{issue.title} · {URGENCY[issue.urgency]}</p>
        {issue.cause && <p className="plain">Likely cause: {issue.cause}</p>}
        {issue.advice && <p className="plain">Next: {issue.advice}</p>}
        {issue.cost && <p className="plain">Rough cost (estimate): {issue.cost}</p>}
      </div>
    </div>
  ));
}

export function Facts({ title, facts }: { title: string; facts: Fact[] }) {
  return (
    <div>
      <h2>{title}</h2>
      <dl className="list">
        {facts.map((f, i) => (
          <div className="row step" key={i}>
            <div className="fact">
              <dt className="muted small">{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          </div>
        ))}
      </dl>
    </div>
  );
}
