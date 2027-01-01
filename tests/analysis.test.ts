import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeCloseup, needsCloseup, parseAnalysis, parseAsk, parseCloseup } from "@/lib/analysis";
import { markDone } from "@/lib/home";
import { redact, redactItem, sensitiveLabel } from "@/lib/redact";
import { search } from "@/lib/search";
import type { HouseRecord } from "@/lib/types";

const now = new Date("2027-01-01T12:00:00Z");

test("parses the richer fields and drops junk", () => {
  const r = parseAnalysis(
    {
      kind: "appliance",
      name: "Combi boiler",
      brand: "Worcester Bosch",
      model: "Greenstar 30i",
      confidence: "certain",
      readings: [{ label: "Pressure", value: "1.1 bar", confidence: "high" }, { label: "", value: "x" }, null],
      details: [{ label: "Fuel", value: "Natural gas" }],
      issues: [{ title: "Leak", urgency: "now", cause: "Seal", cost: "£80–£150" }],
      label_box_2d: [100, 100, 300, 400],
      photoTip: "Photograph the rating plate",
    },
    "Kitchen",
    now
  );
  assert.equal(r.confidence, "medium");
  assert.deepEqual(r.readings, [{ label: "Pressure", value: "1.1 bar", confidence: "high" }]);
  assert.equal(r.details[0].confidence, "medium");
  assert.equal(r.issues[0].urgency, "monitor");
  assert.equal(r.issues[0].cost, "£80–£150");
  assert.equal(r.labelBox?.x, 0.1);
  assert.equal(r.location, "Kitchen");
});

test("never keeps serial, account or document numbers or postcodes", () => {
  const r = parseAnalysis(
    {
      kind: "place",
      name: "Documents",
      location: "Study, SW1A 1AA",
      notes: "Serial No: 7716-150-0042198",
      readings: [
        { label: "Serial number", value: "E10BG04417" },
        { label: "MPAN", value: "1200023305967" },
        { label: "Plate", value: "S/N AB12345 30 kW" },
        { label: "Meter reading", value: "014872.6 kWh" },
      ],
      items: [{ name: "Passport 123456789", detail: "card 4111 1111 1111 1111" }],
    },
    "",
    now
  );
  assert.equal(r.location, "Study");
  assert.equal(r.notes, undefined);
  assert.deepEqual(r.readings.map((f) => f.value), ["30 kW", "014872.6 kWh"]);
  assert.equal(r.items[0].name, "Passport");
  assert.equal(r.items[0].detail, "card");
});

test("document numbers read off a page are dropped too", () => {
  const raw = { kind: "place", readings: [{ label: "Cover", value: "Passport 123456789" }] };
  assert.equal(parseAnalysis(raw, "", now).readings[0].value, "Passport");
});

test("redaction leaves useful text alone", () => {
  for (const kept of ["Greenstar 30i", "WAJ2800?GB", "Call 0800 111 999", "EXP 08/2027", "RCD 63A 30mA", "-18°C"]) {
    assert.equal(redact(kept), kept);
  }
  assert.equal(redactItem("Nurofen 200mg (2)"), "Nurofen 200mg (2)");
  assert.equal(sensitiveLabel("Meter reading"), false);
  assert.equal(sensitiveLabel("Meter serial number"), true);
});

test("maintenance intervals become dated reminders", () => {
  const { reminders } = parseAnalysis(
    {
      maintenance: [
        { title: "Boiler service", category: "service", everyMonths: 12, due: "" },
        { title: "Ibuprofen expires", category: "other", everyMonths: 0, due: "2027-08-31" },
        { title: "No date at all", category: "other", everyMonths: 0 },
      ],
    },
    "",
    now
  );
  assert.deepEqual(
    reminders.map((r) => [r.title, r.due, r.everyMonths]),
    [["Boiler service", "2028-01-01", 12], ["Ibuprofen expires", "2027-08-31", 0]]
  );
});

test("a done reminder rolls on by its own interval, and one-offs go", () => {
  const base = { id: "a", title: "Filter", due: "2027-01-01", category: "filter" as const };
  assert.equal(markDone([{ ...base, everyMonths: 0 }], "a").length, 0);
  const [next] = markDone([{ ...base, everyMonths: 2 }], "a");
  const months = (new Date(next.due).getTime() - Date.now()) / (30 * 864e5);
  assert.ok(months > 1.5 && months < 2.5);
  assert.equal(markDone([base], "a").length, 1);
});

test("a second look is only taken when it can help", () => {
  const appliance = parseAnalysis({ kind: "appliance", confidence: "high" }, "", now);
  assert.equal(needsCloseup(appliance), true);
  assert.equal(needsCloseup({ ...appliance, model: "30i" }), false);
  assert.equal(needsCloseup({ ...appliance, model: "WAJ2800?GB" }), true);
  assert.equal(needsCloseup(parseAnalysis({ kind: "place", confidence: "low" }, "", now)), false);
  const meter = parseAnalysis({ kind: "utility", utilityKind: "gasmeter", confidence: "high" }, "", now);
  assert.equal(needsCloseup(meter), true);
});

test("the second look fills gaps without overwriting surer facts", () => {
  const first = parseAnalysis(
    {
      kind: "appliance",
      model: "WAJ2800?GB",
      readings: [{ label: "Display", value: "E18", confidence: "high" }, { label: "Load", value: "7?g", confidence: "low" }],
      photoTip: "Closer please",
    },
    "",
    now
  );
  const merged = mergeCloseup(
    first,
    parseCloseup({
      model: "WAJ28008GB",
      confidence: "high",
      readings: [{ label: "display", value: "E13", confidence: "medium" }, { label: "load", value: "7 kg", confidence: "high" }],
    })
  );
  assert.equal(merged.model, "WAJ28008GB");
  assert.equal(merged.stepsGeneral, true);
  assert.equal(merged.photoTip, undefined);
  assert.deepEqual(merged.readings.map((f) => f.value), ["E18", "7 kg"]);
});

test("answers keep triage fields and only known sources", () => {
  const a = parseAsk({ title: "Leak", urgency: "urgent", cost: "£100", sources: ["a", "zz"], steps: "no" }, new Set(["a"]));
  assert.equal(a.urgency, "urgent");
  assert.deepEqual(a.sources, ["a"]);
  assert.deepEqual(a.steps, []);
  assert.equal(parseAsk({ urgency: "none" }, new Set()).urgency, undefined);
});

test("search finds what was read from a photo", () => {
  const record: HouseRecord = {
    id: "f",
    kind: "utility",
    name: "Fuse box",
    room: "Hall",
    location: "Hall cupboard",
    items: [],
    readings: [{ label: "Circuit 1", value: "Cooker, B32" }],
  };
  assert.equal(search([record], "cooker fuse")[0]?.record.id, "f");
});
