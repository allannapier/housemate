import { daysUntil, dueText, shortDate } from "@/lib/home";
import type { HouseRecord, Reminder } from "@/lib/types";
import Icon from "./Icon";
import LookUp from "./LookUp";
import { RecordImage } from "./Photo";
import { Facts, Issues, Steps } from "./Rows";

interface Props {
  record: HouseRecord;
  reminders: Reminder[];
  /** Example cards are written by hand and can't be changed. */
  example: boolean;
  onBack: () => void;
  onEdit: () => void;
  onAsk: () => void;
  onMarkDone: (reminderId: string) => void;
  onKeepLookup: (web: HouseRecord["web"]) => void;
}

export default function Device({ record, reminders, example, onBack, onEdit, onAsk, onMarkDone, onKeepLookup }: Props) {
  const model = [record.brand, record.model].filter(Boolean).join(" ");
  const noun =
    record.kind !== "appliance"
      ? ""
      : /boiler/i.test(record.name) ? " boiler" : ` ${record.name.split(/\s+/).pop()!.toLowerCase()}`;

  return (
    <div className="screen">
      <header className="bar tight">
        <button className="iconbtn" aria-label="Back" onClick={onBack}>
          <Icon name="back" />
        </button>
        <span style={{ flex: 1 }} />
        {!example && <button className="textbtn" onClick={onEdit}>Edit</button>}
      </header>
      <main>
        {example && <p className="tip">Example card, not read from a photo. Add your own and Gemini reads it.</p>}
        <div className="photo medium">
          <RecordImage record={record} />
        </div>
        <div>
          <h1>{record.name}</h1>
          {model && <p className="muted">{model}</p>}
          <p className="where">
            <Icon name="pin" />
            <span>{record.location || "Location to confirm"}</span>
          </p>
        </div>
        {reminders.map((r) => (
          <div className="due info" key={r.id}>
            <Icon name="bell" />
            <div>
              <b>{r.category === "service" ? `Service ${shortDate(r.due)}` : r.title}</b>
              <span>{daysUntil(r.due) > 0 ? dueText(r.due).replace("Due in", "In") : dueText(r.due)}</span>
            </div>
            <button className="chip" onClick={() => onMarkDone(r.id)}>Mark done</button>
          </div>
        ))}
        <Issues issues={record.issues ?? []} />
        {(record.kind === "appliance" || record.brand || record.model) && (
          <LookUp record={record} canKeep={!example} onKeep={onKeepLookup} />
        )}
        {!!record.steps?.length && (
          <div>
            <h2>{record.stepsGeneral || !record.model ? "General steps" : "If it stops working"}</h2>
            <Steps steps={record.steps} />
          </div>
        )}
        {!!record.readings?.length && (
          <Facts
            title={record.photographed ? `Read on ${shortDate(record.photographed)}` : "Read from the photo"}
            facts={record.readings}
          />
        )}
        {!!record.details?.length && <Facts title="Details" facts={record.details} />}
        {record.notes && <p className="muted">{record.notes}</p>}
        {!!record.items.length && (
          <div>
            <h2>{record.items.length} {record.items.length === 1 ? "thing" : "things"} here</h2>
            <ul className="list">
              {record.items.map((item) => (
                <li className="row step" key={item.id}>
                  <span>{item.name}{item.detail && <span className="muted small"> · {item.detail}</span>}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </main>
      <footer className="dock">
        <button className="btn sec" onClick={onAsk}>
          <Icon name="chat" />
          Ask about this{noun}
        </button>
      </footer>
    </div>
  );
}
