/**
 * Saved homes: records and reminders in D1, photos in R2, all filed under a home rather
 * than a person so that a home can be shared later.
 */
import { noEntries, type Changes, type Entries } from "./changes";
import type { Database } from "./limits";

/** The parts of an R2 binding used here. */
export interface Bucket {
  put(key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer>; httpMetadata?: { contentType?: string } } | null>;
  delete(keys: string | string[]): Promise<unknown>;
}

const TABLES = [
  `CREATE TABLE IF NOT EXISTS home_members (email TEXT PRIMARY KEY, home_id TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS home_entries (
    home_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (home_id, kind, id))`,
];

/** The home this account belongs to, made on first use. */
export async function homeOf(db: Database, email: string): Promise<string> {
  const results = await db.batch([
    ...TABLES.map((sql) => db.prepare(sql)),
    db.prepare("INSERT OR IGNORE INTO home_members (email, home_id) VALUES (?1, ?2)").bind(email, crypto.randomUUID()),
    db.prepare("SELECT home_id FROM home_members WHERE email = ?1").bind(email),
  ]);
  return (results[results.length - 1].results[0] as { home_id: string }).home_id;
}

export const photoKey = (homeId: string, photoId: string) => `${homeId}/${photoId}`;
export const validPhotoId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{1,64}$/.test(id);

const MAX_ENTRY = 200_000;
const MAX_ENTRIES = 5000;
/** D1 takes at most 2MB in one value. */
const CHUNK = 1_000_000;

const isEntry = (e: unknown) => {
  const id = (e as { id?: unknown } | null)?.id;
  return typeof id === "string" && id.length > 0 && id.length <= 100 && JSON.stringify(e).length <= MAX_ENTRY;
};
const isList = (list: unknown, ok: (e: unknown) => boolean) =>
  Array.isArray(list) && list.length <= MAX_ENTRIES && list.every(ok);

export function validChanges(body: unknown): body is Changes {
  const { put, remove } = (body ?? {}) as Partial<Changes>;
  const isId = (id: unknown) => typeof id === "string";
  return (
    isList(put?.records, isEntry) && isList(put?.reminders, isEntry) &&
    isList(remove?.records, isId) && isList(remove?.reminders, isId)
  );
}

/** JSON arrays of at most about a megabyte each. */
function chunks(entries: unknown[]): string[] {
  const out: string[][] = [];
  let size = CHUNK;
  for (const text of entries.map((e) => JSON.stringify(e))) {
    if (size + text.length > CHUNK) {
      out.push([]);
      size = 0;
    }
    out[out.length - 1].push(text);
    size += text.length;
  }
  return out.map((list) => `[${list.join(",")}]`);
}

/** Apply a device's changes, in one transaction, and return the whole home as it now is. */
export async function saveHome(db: Database, photos: Bucket, homeId: string, sent: Changes): Promise<Entries> {
  const upsert = `INSERT INTO home_entries (home_id, kind, id, data)
    SELECT ?1, ?2, json_extract(value, '$.id'), value FROM json_each(?3) WHERE true
    ON CONFLICT (home_id, kind, id) DO UPDATE SET data = excluded.data`;
  const remove = `DELETE FROM home_entries
    WHERE home_id = ?1 AND kind = ?2 AND id IN (SELECT value FROM json_each(?3)) RETURNING data`;
  const kinds = [
    ["record", sent.put.records, sent.remove.records],
    ["reminder", sent.put.reminders, sent.remove.reminders],
  ] as const;

  const writes = kinds.flatMap(([kind, put]) => chunks(put).map((json) => db.prepare(upsert).bind(homeId, kind, json)));
  const deletes = kinds
    .filter(([, , ids]) => ids.length)
    .map(([kind, , ids]) => db.prepare(remove).bind(homeId, kind, JSON.stringify(ids)));
  const read = db.prepare("SELECT kind, data FROM home_entries WHERE home_id = ?1 ORDER BY rowid").bind(homeId);
  const results = await db.batch([...writes, ...deletes, read]);

  const home = noEntries();
  for (const { kind, data } of results[results.length - 1].results as { kind: string; data: string }[]) {
    if (kind === "record") home.records.unshift(JSON.parse(data));
    else home.reminders.push(JSON.parse(data));
  }

  // A deleted card's photo goes too, unless another card shows it.
  const used = new Set(home.records.map((r) => r.photoId));
  const unused = results
    .slice(writes.length, -1)
    .flatMap((r) => r.results as { data: string }[])
    .map((row) => (JSON.parse(row.data) as { photoId?: unknown }).photoId)
    .filter((id): id is string => validPhotoId(id) && !used.has(id));
  if (unused.length) {
    await photos
      .delete([...new Set(unused)].map((id) => photoKey(homeId, id)))
      .catch((err) => console.error("couldn’t delete photos", err));
  }
  return home;
}
