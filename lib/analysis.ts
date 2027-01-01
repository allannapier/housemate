import type { AnalyseResult, Box, RecordKind, ReminderCategory, Urgency, UtilityKind } from "./types";

/* Gemini output is untrusted: keep only fields of the expected shape. */
/* eslint-disable @typescript-eslint/no-explicit-any */

const text = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown): any[] => (Array.isArray(v) ? v.filter((e) => e != null).slice(0, 60) : []);
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback;

const UTILITY_KINDS: readonly UtilityKind[] = [
  "stopcock", "fusebox", "gasmeter", "electricmeter", "watermeter", "boiler", "other",
];

/** Gemini's [ymin, xmin, ymax, xmax] on a 0–1000 grid → fractions of the image. */
export function toBox(v: unknown): Box | undefined {
  if (!Array.isArray(v) || v.length !== 4 || !v.every((n) => typeof n === "number" && n >= 0 && n <= 1000)) {
    return undefined;
  }
  const [y1, x1, y2, x2] = v.map((n: number) => n / 1000);
  return x2 > x1 && y2 > y1 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : undefined;
}

export function parseAnalysis(raw: any, room: string): AnalyseResult {
  const kind = oneOf<RecordKind>(raw?.kind, ["place", "appliance", "utility"], "place");
  return {
    demo: false,
    kind,
    name: text(raw?.name, 80) || "New photo",
    location: text(raw?.location) || room,
    brand: text(raw?.brand, 80) || undefined,
    model: text(raw?.model, 80) || undefined,
    utilityKind: kind === "utility" ? oneOf(raw?.utilityKind, UTILITY_KINDS, "other") : undefined,
    notes: text(raw?.notes, 300) || undefined,
    steps: list(raw?.steps).map((s) => text(s)).filter(Boolean),
    items: list(raw?.items)
      .map((i) => ({ name: text(i?.name, 120), detail: text(i?.detail) || undefined, box: toBox(i?.box_2d) }))
      .filter((i) => i.name),
    others: list(raw?.others)
      .map((o) => {
        const otherKind = oneOf(o?.kind, ["appliance", "utility"] as const, "appliance");
        return {
          kind: otherKind,
          name: text(o?.name, 80),
          location: text(o?.location),
          utilityKind: otherKind === "utility" ? oneOf(o?.utilityKind, UTILITY_KINDS, "other") : undefined,
        };
      })
      .filter((o) => o.name),
    issues: list(raw?.issues)
      .map((i) => ({
        title: text(i?.title, 120),
        urgency: oneOf<Urgency>(i?.urgency, ["monitor", "diy", "professional", "urgent"], "monitor"),
        advice: text(i?.advice, 300) || undefined,
      }))
      .filter((i) => i.title),
    reminders: list(raw?.reminders)
      .map((r) => ({
        title: text(r?.title, 80),
        due: text(r?.due, 10),
        category: oneOf<ReminderCategory>(r?.category, ["service", "safety", "filter", "warranty", "other"], "other"),
      }))
      .filter((r) => r.title && /^\d{4}-\d{2}-\d{2}$/.test(r.due)),
  };
}
