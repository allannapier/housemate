import { redact, redactItem, sensitiveLabel } from "./redact";
import type {
  AnalyseResult, AskResult, Box, CloseupResult, Confidence, Fact, Lookup, RecordKind, ReminderCategory, Urgency, UtilityKind,
} from "./types";

/* Gemini output is untrusted: keep only fields of the expected shape. */
/* eslint-disable @typescript-eslint/no-explicit-any */

const text = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown): any[] => (Array.isArray(v) ? v.filter((e) => e != null).slice(0, 60) : []);
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback;

const UTILITY_KINDS: readonly UtilityKind[] = [
  "stopcock", "fusebox", "gasmeter", "electricmeter", "watermeter", "boiler", "other",
];
const URGENCIES: readonly Urgency[] = ["monitor", "diy", "professional", "urgent"];
const CONFIDENCES: readonly Confidence[] = ["high", "medium", "low"];
const CATEGORIES: readonly ReminderCategory[] = ["service", "safety", "filter", "warranty", "other"];
const RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };

/** Gemini's [ymin, xmin, ymax, xmax] on a 0–1000 grid → fractions of the image. */
export function toBox(v: unknown): Box | undefined {
  if (!Array.isArray(v) || v.length !== 4 || !v.every((n) => typeof n === "number" && n >= 0 && n <= 1000)) {
    return undefined;
  }
  const [y1, x1, y2, x2] = v.map((n: number) => n / 1000);
  return x2 > x1 && y2 > y1 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : undefined;
}

function facts(v: unknown, clean = redact): Fact[] {
  return list(v)
    .map((f) => ({
      label: text(f?.label, 60),
      value: clean(text(f?.value, 160)),
      confidence: oneOf(f?.confidence, CONFIDENCES, "medium"),
    }))
    .filter((f) => f.label && f.value && !sensitiveLabel(f.label));
}

const brandOrModel = (v: unknown) => redact(text(v, 80)) || undefined;

/** Dated reminders from what was seen, and from suggested service intervals. */
function reminders(raw: unknown, now: Date): AnalyseResult["reminders"] {
  return list(raw)
    .map((r) => {
      const everyMonths = Number.isInteger(r?.everyMonths) && r.everyMonths > 0 && r.everyMonths <= 120 ? r.everyMonths : 0;
      let due = text(r?.due, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || isNaN(Date.parse(due))) {
        const next = new Date(now);
        next.setMonth(next.getMonth() + everyMonths);
        due = everyMonths ? next.toISOString().slice(0, 10) : "";
      }
      return { title: redact(text(r?.title, 80)), due, everyMonths, category: oneOf(r?.category, CATEGORIES, "other") };
    })
    .filter((r) => r.title && r.due)
    .slice(0, 5);
}

export function parseAnalysis(raw: any, room: string, now = new Date()): AnalyseResult {
  const kind = oneOf<RecordKind>(raw?.kind, ["place", "appliance", "utility"], "place");
  return {
    demo: false,
    kind,
    name: redact(text(raw?.name, 80)) || "New photo",
    location: redact(text(raw?.location)) || room,
    brand: brandOrModel(raw?.brand),
    model: brandOrModel(raw?.model),
    utilityKind: kind === "utility" ? oneOf(raw?.utilityKind, UTILITY_KINDS, "other") : undefined,
    confidence: oneOf(raw?.confidence, CONFIDENCES, "medium"),
    notes: redact(text(raw?.notes, 300)) || undefined,
    // In a drawer or on a shelf, long numbers belong to documents.
    details: facts(raw?.details, kind === "place" ? redactItem : redact),
    readings: facts(raw?.readings, kind === "place" ? redactItem : redact),
    photoTip: text(raw?.photoTip, 200) || undefined,
    labelBox: toBox(raw?.label_box_2d),
    steps: list(raw?.steps).map((s) => text(s)).filter(Boolean).slice(0, 6),
    stepsGeneral: raw?.stepsGeneral === true || undefined,
    items: list(raw?.items)
      .map((i) => ({
        name: redactItem(text(i?.name, 120)),
        detail: redactItem(text(i?.detail)) || undefined,
        box: toBox(i?.box_2d),
      }))
      .filter((i) => i.name),
    others: list(raw?.others)
      .map((o) => {
        const otherKind = oneOf(o?.kind, ["appliance", "utility"] as const, "appliance");
        return {
          kind: otherKind,
          name: redact(text(o?.name, 80)),
          location: redact(text(o?.location)),
          utilityKind: otherKind === "utility" ? oneOf(o?.utilityKind, UTILITY_KINDS, "other") : undefined,
          brand: brandOrModel(o?.brand),
          model: brandOrModel(o?.model),
        };
      })
      .filter((o) => o.name),
    issues: list(raw?.issues)
      .map((i) => ({
        title: text(i?.title, 120),
        urgency: oneOf(i?.urgency, URGENCIES, "monitor"),
        cause: text(i?.cause, 300) || undefined,
        advice: text(i?.advice, 300) || undefined,
        cost: text(i?.cost, 80) || undefined,
      }))
      .filter((i) => i.title),
    reminders: reminders(raw?.maintenance, now),
  };
}

export function parseCloseup(raw: any): CloseupResult {
  return {
    demo: false,
    brand: brandOrModel(raw?.brand),
    model: brandOrModel(raw?.model),
    confidence: oneOf(raw?.confidence, CONFIDENCES, "medium"),
    details: facts(raw?.details),
    readings: facts(raw?.readings),
  };
}

/** Whether a second, closer look is worth the wait. Drawers and shelves never are. */
export function needsCloseup(r: AnalyseResult): boolean {
  if (r.demo || r.kind === "place") return false;
  if (r.confidence === "low" || r.model?.includes("?")) return true;
  if (r.kind === "appliance") return !r.model;
  return /meter$/.test(r.utilityKind ?? "") && !r.readings.length;
}

/** Fill gaps from the closer look; it only replaces what the first pass was less sure of. */
export function mergeCloseup(first: AnalyseResult, closer: CloseupResult): AnalyseResult {
  const merge = (a: Fact[], b: Fact[]) => {
    const out = [...a];
    for (const fact of b) {
      const at = out.findIndex((f) => f.label.toLowerCase() === fact.label.toLowerCase());
      if (at < 0) out.push(fact);
      else if (RANK[fact.confidence ?? "medium"] > RANK[out[at].confidence ?? "medium"]) out[at] = fact;
    }
    return out;
  };
  const betterModel = closer.model && (!first.model || (first.model.includes("?") && !closer.model.includes("?")));
  return {
    ...first,
    brand: first.brand ?? closer.brand,
    model: betterModel ? closer.model : first.model,
    // Steps written without knowing the model are still general ones.
    stepsGeneral: first.stepsGeneral || (betterModel ? true : undefined),
    confidence: betterModel ? closer.confidence : first.confidence,
    details: merge(first.details, closer.details),
    readings: merge(first.readings, closer.readings),
    photoTip: betterModel ? undefined : first.photoTip,
  };
}

export function parseAsk(raw: any, ids: Set<string>): AskResult {
  return {
    demo: false,
    title: text(raw?.title, 80) || "Here’s what I found",
    answer: text(raw?.answer, 900) || "I couldn’t work that out from your home.",
    steps: list(raw?.steps).map((s) => text(s, 300)).filter(Boolean).slice(0, 6),
    urgency: URGENCIES.includes(raw?.urgency) ? raw.urgency : undefined,
    callPro: text(raw?.callPro, 300) || undefined,
    cost: text(raw?.cost, 120) || undefined,
    safety: text(raw?.safety, 400) || undefined,
    sources: list(raw?.sources).filter((id) => ids.has(id)),
  };
}

/** The text is left as Gemini wrote it (Google's terms); only the links are checked. */
export function parseLookup(answer: string, grounding: any): Lookup {
  const suggestions = grounding?.searchEntryPoint?.renderedContent;
  const sources = list(grounding?.groundingChunks)
    .map((c) => ({ url: typeof c?.web?.uri === "string" ? c.web.uri : "", title: text(c?.web?.title, 80) }))
    .filter((s) => s.url.startsWith("https://"));
  return {
    text: answer.slice(0, 4000),
    searched: sources.length > 0 || typeof suggestions === "string",
    sources: [...new Map(sources.map((s) => [s.title || s.url, s])).values()].slice(0, 6),
    suggestions: typeof suggestions === "string" && suggestions ? suggestions : undefined,
  };
}
