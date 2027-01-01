import type { HouseProfile } from "./types";

function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysAgo(days: number): string {
  return daysFromNow(-days);
}

/** Seeded fictional house so judges can test instantly with no sign-up. */
export function demoHouse(): HouseProfile {
  return {
    name: "Demo house",
    label: "14 Rosewood Terrace (fictional demo data)",
    appliances: [
      {
        id: "app-boiler",
        name: "Combi boiler",
        brand: "Worcester Bosch",
        model: "Greenstar 30i",
        location: "Kitchen, cupboard by the back door",
        notes: "Pressure should sit between 1 and 1.5 bar when cold. Reset button is on the front panel.",
        howTo: [
          "Check the pressure gauge — top up via the filling loop if below 1 bar",
          "Press and hold reset for 3 seconds if an error code shows",
          "If it locks out again, note the error code and call a Gas Safe engineer",
        ],
        nextService: daysFromNow(46),
      },
      {
        id: "app-washer",
        name: "Washing machine",
        brand: "Bosch",
        model: "Series 4 WAJ28008GB",
        location: "Utility room",
        notes: "Filter is behind the small flap, bottom right. Drain hose clip inside the flap.",
        howTo: ["Clean the pump filter every 3 months", "Run a 60°C empty wash monthly"],
      },
      {
        id: "app-oven",
        name: "Oven",
        brand: "Neff",
        model: "B3ACE4HN0B",
        location: "Kitchen",
        notes: "Pyrolytic clean cycle. Clock must be set or the oven will not heat after a power cut.",
      },
      {
        id: "app-thermostat",
        name: "Thermostat",
        brand: "Hive",
        model: "Active Heating",
        location: "Hallway wall, by the stairs",
        notes: "Receiver is next to the boiler. Batteries in the thermostat last about a year.",
      },
    ],
    utilities: [
      {
        id: "util-stopcock",
        kind: "stopcock",
        label: "Stopcock (mains water off)",
        location: "Under the kitchen sink, left-hand side, red wheel valve",
        notes: "Turn clockwise to shut off all water to the house.",
      },
      {
        id: "util-fusebox",
        kind: "fusebox",
        label: "Fuse box / consumer unit",
        location: "Hall cupboard, above the coat hooks",
        notes: "RCD switch on the left. Circuits are labelled inside the flap.",
      },
      {
        id: "util-gas",
        kind: "gasmeter",
        label: "Gas meter",
        location: "Outside, white box by the front door",
        notes: "Emergency control valve is the lever next to the meter.",
      },
      {
        id: "util-electric",
        kind: "electricmeter",
        label: "Electricity meter",
        location: "Hall cupboard, below the fuse box",
        notes: "Smart meter — readings sent automatically.",
      },
      {
        id: "util-water",
        kind: "watermeter",
        label: "Water meter",
        location: "Pavement outside the front gate, under the small round cover",
      },
    ],
    items: [
      { id: "item-batteries", name: "Spare batteries (AA & AAA)", location: "Kitchen drawer", detail: "Left side, in the small tub", lastSeen: daysAgo(3) },
      { id: "item-passports", name: "Passports", location: "Study desk", detail: "Top drawer, blue folder", lastSeen: daysAgo(20) },
      { id: "item-allen", name: "Allen keys", location: "Garage workbench", detail: "Red pouch by the vice", lastSeen: daysAgo(9) },
      { id: "item-charger", name: "USB-C charger & cable", location: "Living room", detail: "Sideboard drawer, with the remotes", lastSeen: daysAgo(1) },
      { id: "item-torches", name: "Torch", location: "Hall cupboard", detail: "On the shelf under the fuse box", lastSeen: daysAgo(15) },
      { id: "item-firstaid", name: "First aid kit", location: "Bathroom cabinet", detail: "Top shelf", lastSeen: daysAgo(30) },
      { id: "item-sparekeys", name: "Spare house keys", location: "Kitchen drawer", detail: "Hook at the back of the drawer", lastSeen: daysAgo(12) },
      { id: "item-bulbs", name: "Spare light bulbs", location: "Utility room cupboard", detail: "Box labelled 'bulbs', mostly GU10", lastSeen: daysAgo(40) },
      { id: "item-manuals", name: "Appliance manuals", location: "Study shelf", detail: "Ring binder, second shelf", lastSeen: daysAgo(60) },
      { id: "item-wd40", name: "WD-40 & bike pump", location: "Garage", detail: "By the bikes, left wall", lastSeen: daysAgo(6) },
    ],
    reminders: [
      { id: "rem-boiler", title: "Boiler annual service", due: daysFromNow(46), detail: "Worcester Bosch Greenstar 30i — book a Gas Safe engineer", category: "service" },
      { id: "rem-smoke", title: "Smoke alarm batteries", due: daysFromNow(9), detail: "Hall and landing alarms — test buttons too", category: "safety" },
      { id: "rem-filter", title: "Washing machine filter clean", due: daysFromNow(18), detail: "Pump filter, bottom-right flap. Have a tray ready.", category: "filter" },
      { id: "rem-gutter", title: "Clear gutters", due: daysFromNow(75), detail: "Back gutter overflows in heavy rain", category: "other" },
      { id: "rem-warranty", title: "Oven warranty ends", due: daysFromNow(120), detail: "Neff B3ACE4HN0B — decide on extension before this date", category: "warranty" },
    ],
    issues: [
      {
        id: "issue-damp",
        title: "Damp patch on bathroom ceiling",
        location: "Bathroom, corner above the shower",
        urgency: "monitor",
        likelyCause: "Condensation from showers plus a tired extractor fan; no sign of an active leak from above.",
        steps: [
          "Run the extractor for 20 minutes after showers",
          "Wipe the patch and photograph it weekly to check for growth",
          "If it spreads or smells musty, get the fan and loft insulation checked",
        ],
        tools: ["Step ladder", "Mould spray", "Phone for progress photos"],
        costBand: "£0–£30 DIY; £80–£150 if the fan needs replacing",
        safety: "Keep electrics (fan, light fitting) dry. Do not open the ceiling yourself.",
        status: "watching",
      },
    ],
  };
}

/** IDs of every seeded demo entry, so real entries can be kept when demo data is removed. */
export const DEMO_ENTRY_IDS = new Set([
  "app-boiler", "app-washer", "app-oven", "app-thermostat",
  "util-stopcock", "util-fusebox", "util-gas", "util-electric", "util-water",
  "item-batteries", "item-passports", "item-allen", "item-charger", "item-torches",
  "item-firstaid", "item-sparekeys", "item-bulbs", "item-manuals", "item-wd40",
  "rem-boiler", "rem-smoke", "rem-filter", "rem-gutter", "rem-warranty",
  "issue-damp",
]);

/** A blank profile for a real house, with no fictional entries. */
export function emptyHouse(): HouseProfile {
  return {
    name: "My house",
    label: "built from your photos, saved in this browser",
    appliances: [],
    utilities: [],
    items: [],
    reminders: [],
    issues: [],
  };
}
