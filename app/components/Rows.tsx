import type { HouseRecord } from "@/lib/types";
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
