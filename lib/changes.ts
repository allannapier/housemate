/**
 * What changed between two copies of a home. A device sends only what it changed since it
 * last heard from the server, so an old copy can't bring back or overwrite anything else.
 */
import type { HouseRecord, Reminder } from "./types";

export interface Entries {
  /** Newest first. */
  records: HouseRecord[];
  reminders: Reminder[];
}

export interface Changes {
  /** Added or edited. Records are oldest first, the order they were added in. */
  put: Entries;
  remove: { records: string[]; reminders: string[] };
}

export const noEntries = (): Entries => ({ records: [], reminders: [] });

function compare<T extends { id: string }>(from: T[], to: T[]) {
  const before = new Map(from.map((e) => [e.id, JSON.stringify(e)]));
  const kept = new Set(to.map((e) => e.id));
  return {
    put: to.filter((e) => before.get(e.id) !== JSON.stringify(e)),
    remove: from.filter((e) => !kept.has(e.id)).map((e) => e.id),
  };
}

export function changes(from: Entries, to: Entries): Changes {
  const records = compare(from.records, to.records);
  const reminders = compare(from.reminders, to.reminders);
  return {
    put: { records: records.put.reverse(), reminders: reminders.put },
    remove: { records: records.remove, reminders: reminders.remove },
  };
}

export const hasChanges = ({ put, remove }: Changes) =>
  [put.records, put.reminders, remove.records, remove.reminders].some((list) => list.length > 0);

function merge<T extends { id: string }>(list: T[], put: T[], remove: string[], newestFirst: boolean): T[] {
  const updates = new Map(put.map((e) => [e.id, e]));
  const gone = new Set(remove);
  const merged = list.filter((e) => !gone.has(e.id)).map((e) => updates.get(e.id) ?? e);
  const known = new Set(list.map((e) => e.id));
  const added = put.filter((e) => !known.has(e.id));
  return newestFirst ? [...added.reverse(), ...merged] : [...merged, ...added];
}

export function applyChanges(home: Entries, { put, remove }: Changes): Entries {
  return {
    records: merge(home.records, put.records, remove.records, true),
    reminders: merge(home.reminders, put.reminders, remove.reminders, false),
  };
}
