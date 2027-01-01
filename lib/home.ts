import type { Capture } from "./live";
import { uid, type Home, type HouseRecord, type Reminder, type UtilityKind } from "./types";

export const DEFAULT_ROOMS = ["Kitchen", "Study", "Hall", "Bathroom"];

const KNOWN_ROOMS: [RegExp, string][] = [
  [/utility room/i, "Utility room"],
  [/living room|lounge|sitting room/i, "Living room"],
  [/dining room/i, "Dining room"],
  [/bedroom/i, "Bedroom"],
  [/bathroom|en.?suite|toilet/i, "Bathroom"],
  [/kitchen/i, "Kitchen"],
  [/study|office/i, "Study"],
  [/hall|landing|stairs/i, "Hall"],
  [/garage/i, "Garage"],
  [/loft|attic/i, "Loft"],
  [/garden|outside|pavement|shed|front door|gate/i, "Outside"],
];

export function roomFrom(text: string): string {
  return KNOWN_ROOMS.find(([re]) => re.test(text))?.[1] ?? "";
}

export const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const emptyHome = (): Home => ({ example: false, records: [], reminders: [] });

/** Put new cards in the home. The example home makes way for them; a real one is kept. */
export function addRecords(home: Home, records: HouseRecord[], reminders: Reminder[] = []): Home {
  if (!records.length) return home;
  // A new house-wide reminder (smoke alarms, say) replaces the old one of the same name.
  const titles = new Set(reminders.filter((r) => !r.recordId).map((r) => r.title.toLowerCase()));
  const base = home.example ? emptyHome() : home;
  return {
    example: false,
    records: [...records, ...base.records],
    reminders: [...base.reminders.filter((r) => r.recordId || !titles.has(r.title.toLowerCase())), ...reminders],
  };
}

/** The things checked at the end of a tour, as ordinary cards. Their stills are saved separately. */
export function tourRecords(things: Capture[]): HouseRecord[] {
  return things.map((thing) => {
    const room = capitalise(thing.room.trim());
    return {
      id: uid(),
      kind: thing.kind,
      name: thing.name.trim(),
      room,
      // Emergency cards show the location, so it should not be blank.
      location: thing.location || room,
      notes: thing.note || undefined,
      items: [],
      photographed: today(),
    };
  });
}

export const today = () => new Date().toISOString().slice(0, 10);

const asDate = (iso: string) => new Date(iso + "T00:00:00");

export function daysUntil(iso: string): number {
  return Math.round((asDate(iso).getTime() - asDate(today()).getTime()) / 864e5);
}

export function shortDate(iso: string, withYear = false): string {
  const d = asDate(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  });
}

export function dueText(iso: string): string {
  const days = daysUntil(iso);
  if (days < 0) return `Overdue by ${-days} ${days === -1 ? "day" : "days"}`;
  if (days === 0) return "Due today";
  return `Due in ${days} ${days === 1 ? "day" : "days"}`;
}

export function nextReminder(reminders: Reminder[]): Reminder | undefined {
  return [...reminders].sort((a, b) => a.due.localeCompare(b.due))[0];
}

/** Roll a finished reminder on to its next date, or drop it if it was one-off. */
export function markDone(reminders: Reminder[], id: string): Reminder[] {
  const months = { service: 12, safety: 6, filter: 3, warranty: 0, other: 0 };
  return reminders.flatMap((r) => {
    if (r.id !== id) return [r];
    const every = r.everyMonths ?? months[r.category];
    if (!every) return [];
    const next = new Date();
    next.setMonth(next.getMonth() + every);
    return [{ ...r, due: next.toISOString().slice(0, 10) }];
  });
}

export function cardSubtitle(r: HouseRecord): string {
  if (r.kind === "utility") return r.location;
  const room = r.room || r.location;
  if (r.kind === "place" && r.items.length) {
    return `${room} · ${r.items.length} ${r.items.length === 1 ? "thing" : "things"}`;
  }
  return room;
}

// ---- Upgrading homes saved by the first version of the app ----

/** Ids the first version seeded as demo data; they are not carried over. */
const OLD_DEMO_IDS = new Set([
  "app-boiler", "app-washer", "app-oven", "app-thermostat",
  "util-stopcock", "util-fusebox", "util-gas", "util-electric", "util-water",
  "item-batteries", "item-passports", "item-allen", "item-charger", "item-torches",
  "item-firstaid", "item-sparekeys", "item-bulbs", "item-manuals", "item-wd40",
  "rem-boiler", "rem-smoke", "rem-filter", "rem-gutter", "rem-warranty",
  "issue-damp",
]);

/* eslint-disable @typescript-eslint/no-explicit-any */
export function upgradeV1(old: any): Home {
  const real = (list: any): any[] =>
    Array.isArray(list) ? list.filter((e) => e && !OLD_DEMO_IDS.has(e.id)) : [];
  const home = emptyHome();
  const base = (e: any, name: string) => ({
    id: String(e.id ?? uid()),
    name,
    room: roomFrom(e.location ?? ""),
    location: e.location ?? "",
    items: [],
  });

  for (const a of real(old?.appliances)) {
    home.records.push({
      ...base(a, a.name),
      kind: "appliance",
      brand: a.brand,
      model: a.model,
      notes: a.notes,
      steps: a.howTo,
    });
    if (a.nextService) {
      home.reminders.push({ id: uid(), title: `${a.name} service`, due: a.nextService, category: "service", recordId: a.id });
    }
  }
  for (const u of real(old?.utilities)) {
    home.records.push({
      ...base(u, u.label),
      kind: "utility",
      utilityKind: u.kind as UtilityKind,
      notes: u.notes,
    });
  }
  // Loose items are grouped into one place per location.
  const places = new Map<string, HouseRecord>();
  for (const i of real(old?.items)) {
    const location = i.location || "Location to confirm";
    let place = places.get(location.toLowerCase());
    if (!place) {
      place = { id: uid(), kind: "place", name: location, room: roomFrom(location), location, items: [], photographed: i.lastSeen };
      places.set(location.toLowerCase(), place);
    }
    place.items.push({ id: String(i.id ?? uid()), name: i.name, detail: i.detail });
  }
  home.records.push(...places.values());
  for (const issue of real(old?.issues)) {
    const location = issue.location ?? "";
    home.records.push({
      ...base(issue, issue.title),
      kind: "place",
      location,
      issues: [{ title: issue.title, urgency: issue.urgency, advice: issue.steps?.[0] ?? issue.likelyCause }],
    });
  }
  for (const r of real(old?.reminders)) {
    home.reminders.push({ id: r.id, title: r.title, due: r.due, category: r.category ?? "other" });
  }
  return home;
}
