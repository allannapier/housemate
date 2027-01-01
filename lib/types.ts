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
  advice?: string;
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
  items: Item[];
  issues?: Issue[];
  photoId?: string; // stored in IndexedDB
  photoUrl?: string; // bundled artwork for the example home
  photographed?: string; // ISO date
}

export type ReminderCategory = "service" | "safety" | "filter" | "warranty" | "other";

export interface Reminder {
  id: string;
  title: string;
  due: string; // ISO date
  category: ReminderCategory;
  recordId?: string;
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
  items: Omit<Item, "id">[];
  /** Other appliances or emergency locations visible in the same photo. */
  others: { kind: "appliance" | "utility"; name: string; location: string; utilityKind?: UtilityKind }[];
  issues: Issue[];
  reminders: { title: string; due: string; category: ReminderCategory }[];
}

export interface AskResult {
  demo: boolean;
  title: string;
  answer: string;
  steps: string[];
  safety?: string;
  /** Ids of the records the answer came from. */
  sources: string[];
}

export const uid = () =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
