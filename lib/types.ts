export type Urgency = "monitor" | "diy" | "professional" | "urgent";

export type UtilityKind =
  | "stopcock"
  | "fusebox"
  | "gasmeter"
  | "electricmeter"
  | "watermeter"
  | "boiler"
  | "other";

/** A card in the house: somewhere things live, an appliance, or an emergency location. */
export type RecordKind = "place" | "appliance" | "utility";

/** Where an item sits in its photo, as fractions (0–1) of the image. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Item {
  id: string;
  name: string;
  detail?: string;
  box?: Box;
}

export interface Issue {
  title: string;
  urgency: Urgency;
  /** The next step to take. */
  advice?: string;
  cause?: string;
  /** Rough UK cost band, always shown as an estimate. */
  cost?: string;
}

export type Confidence = "high" | "medium" | "low";

/** A labelled fact: something read from the photo, or worth remembering about it. */
export interface Fact {
  label: string;
  value: string;
  confidence?: Confidence;
}

/** What Gemini found by searching the web. Google's terms: shown as written, with its search suggestions. */
export interface Lookup {
  text: string;
  /** False when Gemini answered without searching. */
  searched: boolean;
  sources: { url: string; title: string }[];
  /** Google's search suggestions, as HTML. */
  suggestions?: string;
}

export interface HouseRecord {
  id: string;
  kind: RecordKind;
  name: string;
  room: string;
  location: string;
  brand?: string;
  model?: string;
  utilityKind?: UtilityKind;
  notes?: string;
  steps?: string[];
  /** The steps are for this type of appliance, not this exact model. */
  stepsGeneral?: boolean;
  details?: Fact[];
  /** Text and numbers as they appeared when photographed. */
  readings?: Fact[];
  items: Item[];
  issues?: Issue[];
  photoId?: string; // stored in IndexedDB
  photoUrl?: string; // bundled artwork for the example home
  photographed?: string; // ISO date
  /** A web lookup the user chose to keep. Never sent back to Gemini. */
  web?: Lookup & { at: string };
}

export type ReminderCategory = "service" | "safety" | "filter" | "warranty" | "other";

export interface Reminder {
  id: string;
  title: string;
  due: string; // ISO date
  category: ReminderCategory;
  recordId?: string;
  /** Repeat interval; 0 is one-off. Older reminders fall back to their category. */
  everyMonths?: number;
}

export interface Home {
  example: boolean;
  records: HouseRecord[];
  reminders: Reminder[];
}

export interface AnalyseResult {
  demo: boolean;
  kind: RecordKind;
  name: string;
  location: string;
  brand?: string;
  model?: string;
  utilityKind?: UtilityKind;
  notes?: string;
  steps: string[];
  stepsGeneral?: boolean;
  details: Fact[];
  readings: Fact[];
  confidence: Confidence;
  /** What closer photo would help. */
  photoTip?: string;
  /** Where the label or small print is, for a closer second look. */
  labelBox?: Box;
  items: Omit<Item, "id">[];
  /** Other appliances or emergency locations visible in the same photo. */
  others: {
    kind: "appliance" | "utility";
    name: string;
    location: string;
    utilityKind?: UtilityKind;
    brand?: string;
    model?: string;
  }[];
  issues: Issue[];
  reminders: { title: string; due: string; category: ReminderCategory; everyMonths?: number }[];
}

/** The second, closer look at a label: only what it can add. */
export type CloseupResult = Pick<AnalyseResult, "demo" | "brand" | "model" | "details" | "readings" | "confidence">;

export interface AskResult {
  demo: boolean;
  title: string;
  answer: string;
  steps: string[];
  safety?: string;
  /** Set when the question is about a problem. */
  urgency?: Urgency;
  /** When to call a professional. */
  callPro?: string;
  cost?: string;
  /** Ids of the records the answer came from. */
  sources: string[];
}

export const uid = () =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
