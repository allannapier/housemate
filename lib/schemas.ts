/** JSON Schemas for Gemini's structured output. lib/analysis.ts still checks every field. */

const string = { type: "string" };
const strings = { type: "array", items: string };
const box = { type: "array", items: { type: "integer" } };
const oneOf = (...values: string[]) => ({ type: "string", enum: values });
const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object",
  properties,
  required,
});
const array = (items: unknown) => ({ type: "array", items });

const confidence = oneOf("high", "medium", "low");
const urgency = oneOf("monitor", "diy", "professional", "urgent");
const utilityKind = oneOf("stopcock", "fusebox", "gasmeter", "electricmeter", "watermeter", "boiler", "other");
const facts = array(object({ label: string, value: string, confidence }, ["label", "value", "confidence"]));

// Property order is the order Gemini writes in: text is transcribed before it is interpreted.
export const analyseSchema = object(
  {
    kind: oneOf("place", "appliance", "utility"),
    readings: facts,
    brand: string,
    model: string,
    name: string,
    location: string,
    utilityKind,
    confidence,
    details: facts,
    notes: string,
    items: array(object({ name: string, detail: string, box_2d: box }, ["name", "box_2d"])),
    others: array(
      object(
        { kind: oneOf("appliance", "utility"), name: string, location: string, utilityKind, brand: string, model: string },
        ["kind", "name"]
      )
    ),
    steps: strings,
    stepsGeneral: { type: "boolean" },
    issues: array(object({ title: string, cause: string, urgency, advice: string, cost: string }, ["title", "urgency"])),
    maintenance: array(
      object(
        { title: string, category: oneOf("service", "safety", "filter", "warranty", "other"), everyMonths: { type: "integer" }, due: string },
        ["title", "category"]
      )
    ),
    photoTip: string,
    label_box_2d: box,
  },
  ["kind", "readings", "brand", "model", "name", "location", "confidence", "details", "items", "issues"]
);

export const closeupSchema = object(
  { readings: facts, brand: string, model: string, confidence, details: facts },
  ["readings", "brand", "model", "confidence", "details"]
);

export const askSchema = object(
  {
    title: string,
    answer: string,
    urgency: oneOf("none", "monitor", "diy", "professional", "urgent"),
    steps: strings,
    callPro: string,
    cost: string,
    safety: string,
    sources: strings,
  },
  ["title", "answer", "urgency", "steps", "sources"]
);
