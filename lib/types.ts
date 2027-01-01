export type Urgency = "monitor" | "diy" | "professional" | "urgent";

export interface Appliance {
  id: string;
  name: string;
  brand?: string;
  model?: string;
  location: string;
  notes?: string;
  howTo?: string[];
  nextService?: string;
}

export interface Utility {
  id: string;
  kind: "stopcock" | "fusebox" | "gasmeter" | "electricmeter" | "watermeter" | "boiler" | "other";
  label: string;
  location: string;
  notes?: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  location: string;
  detail?: string;
  lastSeen?: string;
}

export interface Reminder {
  id: string;
  title: string;
  due: string; // ISO date
  detail?: string;
  category: "service" | "safety" | "filter" | "warranty" | "other";
}

export interface Issue {
  id: string;
  title: string;
  location: string;
  urgency: Urgency;
  likelyCause?: string;
  steps?: string[];
  tools?: string[];
  costBand?: string;
  safety?: string;
  status: "open" | "watching" | "done";
}

export interface HouseProfile {
  name: string;
  label: string;
  appliances: Appliance[];
  utilities: Utility[];
  items: InventoryItem[];
  reminders: Reminder[];
  issues: Issue[];
}

export interface AnalyseResult {
  demo: boolean;
  summary: string;
  appliances: Omit<Appliance, "id">[];
  utilities: Omit<Utility, "id">[];
  items: Omit<InventoryItem, "id">[];
  issues: Omit<Issue, "id" | "status">[];
  reminders: Omit<Reminder, "id">[];
  confidenceNotes?: string;
}

export interface AskResult {
  demo: boolean;
  answer: string;
  steps: string[];
  safety?: string;
  groundedIn?: string[];
}

export interface TriageResult {
  demo: boolean;
  title: string;
  urgency: Urgency;
  likelyCause: string;
  steps: string[];
  tools: string[];
  costBand: string;
  safety: string;
  callProfessionalIf: string;
}

export const uid = () =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
