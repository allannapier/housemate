import type { HouseRecord, Item } from "./types";

const STOP_WORDS = new Set([
  "a", "an", "the", "my", "our", "is", "are", "where", "wheres", "find", "did", "do", "i", "we",
  "put", "keep", "in", "of", "for", "to",
]);

const singular = (word: string) => (word.length > 3 ? word.replace(/s$/, "") : word);

function terms(query: string): string[] {
  const words = query.toLowerCase().replace(/[’']/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const useful = words.filter((w) => !STOP_WORDS.has(w));
  return (useful.length ? useful : words).map(singular);
}

const matches = (text: string, wanted: string[]) => {
  const hay = text.toLowerCase().replace(/[’']/g, "");
  return wanted.every((w) => hay.includes(w));
};

export interface Hit {
  record: HouseRecord;
  item?: Item;
}

/** Items first, then cards matched by name, by what was read from them, and by where they are. */
export function search(records: HouseRecord[], query: string): Hit[] {
  const wanted = terms(query);
  if (!wanted.length) return [];
  const items: Hit[] = [];
  const named: Hit[] = [];
  const noted: Hit[] = [];
  const located: Hit[] = [];
  for (const record of records) {
    const found = record.items.filter((i) => matches(`${i.name} ${i.detail ?? ""}`, wanted));
    if (found.length) {
      items.push(...found.map((item) => ({ record, item })));
    } else if (matches(`${record.name} ${record.brand ?? ""} ${record.model ?? ""}`, wanted)) {
      named.push({ record });
    } else if (
      [...(record.details ?? []), ...(record.readings ?? [])].some((f) =>
        matches(`${record.name} ${f.label} ${f.value}`, wanted)
      )
    ) {
      noted.push({ record });
    } else if (matches(`${record.name} ${record.location} ${record.room}`, wanted)) {
      located.push({ record });
    }
  }
  return [...items, ...named, ...noted, ...located];
}
