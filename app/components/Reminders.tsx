import { dueText, shortDate } from "@/lib/home";
import type { HouseRecord, Reminder } from "@/lib/types";
import Icon from "./Icon";

interface Props {
  reminders: Reminder[];
  records: HouseRecord[];
  /** The example home's reminders can't be removed. */
  example: boolean;
  onBack: () => void;
  onOpen: (recordId: string) => void;
  onMarkDone: (reminderId: string) => void;
  onRemove: (reminderId: string) => void;
}

export default function Reminders({ reminders, records, example, onBack, onOpen, onMarkDone, onRemove }: Props) {
  const upcoming = [...reminders].sort((a, b) => a.due.localeCompare(b.due));
  return (
    <div className="screen">
      <header className="bar tight">
        <button className="iconbtn" aria-label="Back" onClick={onBack}>
          <Icon name="back" />
        </button>
        <h2>Coming up</h2>
        <span style={{ width: 44 }} />
      </header>
      <main>
        {!upcoming.length && <p className="muted">Nothing coming up.</p>}
        {!!upcoming.length && (
          <ul className="list">
            {upcoming.map((r) => {
              const record = records.find((x) => x.id === r.recordId);
              return (
                <li className="row step" key={r.id}>
                  <div className="fact">
                    <b>{r.title}</b>
                    <p className="muted small">
                      {dueText(r.due)} · {shortDate(r.due, true)}
                    </p>
                    {record && (
                      <button className="textbtn inline" onClick={() => onOpen(record.id)}>
                        {record.name}
                      </button>
                    )}
                  </div>
                  <button className="chip" aria-label={`Mark ${r.title} done`} onClick={() => onMarkDone(r.id)}>
                    Done
                  </button>
                  {!example && (
                    <button className="iconbtn muted" aria-label={`Remove ${r.title}`} onClick={() => onRemove(r.id)}>
                      <Icon name="close" size={20} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
