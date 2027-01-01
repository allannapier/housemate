import type { Home } from "./types";

function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const art = (name: string) => `/example/${name}.svg`;

/** A fictional home, so the app can be tried before taking a photo. */
export function exampleHome(): Home {
  const named = (names: string[]) => names.map((name, i) => ({ id: `ex-item-${name}-${i}`, name }));
  return {
    example: true,
    records: [
      {
        id: "ex-documents",
        kind: "place",
        name: "Documents drawer",
        room: "Study",
        location: "Study, desk, second drawer",
        photoUrl: art("documents"),
        photographed: daysFromNow(-29),
        items: [
          { id: "ex-passports", name: "Passports", box: { x: 0.145, y: 0.18, w: 0.41, h: 0.51 } },
          { id: "ex-births", name: "Birth certificates", box: { x: 0.56, y: 0.16, w: 0.31, h: 0.55 } },
          { id: "ex-logbook", name: "Car logbook", box: { x: 0.14, y: 0.69, w: 0.38, h: 0.17 } },
          { id: "ex-cheque", name: "Chequebook", box: { x: 0.58, y: 0.73, w: 0.28, h: 0.12 } },
        ],
      },
      {
        id: "ex-boiler",
        kind: "appliance",
        name: "Combi boiler",
        room: "Kitchen",
        location: "Kitchen, cupboard by back door",
        brand: "Worcester Bosch",
        model: "Greenstar 30i",
        photoUrl: art("boiler"),
        photographed: daysFromNow(-40),
        steps: ["Check pressure is 1–1.5 bar", "Hold reset for 3 seconds", "Still off? Call a Gas Safe engineer"],
        items: [],
      },
      {
        id: "ex-bits",
        kind: "place",
        name: "Bits drawer",
        room: "Kitchen",
        location: "Kitchen, drawer left of the cooker",
        photoUrl: art("bits"),
        photographed: daysFromNow(-12),
        items: named([
          "Spare batteries (AA & AAA)", "Spare house keys", "USB-C cable", "Electrical tape",
          "Cable ties", "Screwdriver", "Torch", "Fuses", "Tape measure",
        ]),
      },
      {
        id: "ex-stopcock",
        kind: "utility",
        utilityKind: "stopcock",
        name: "Stopcock",
        room: "Kitchen",
        location: "Under kitchen sink",
        notes: "Turn clockwise to shut off the water.",
        photoUrl: art("stopcock"),
        photographed: daysFromNow(-40),
        items: [],
      },
      {
        id: "ex-fusebox",
        kind: "utility",
        utilityKind: "fusebox",
        name: "Fuse box",
        room: "Hall",
        location: "Hall cupboard",
        notes: "Circuits are labelled inside the flap.",
        photoUrl: art("fusebox"),
        photographed: daysFromNow(-40),
        items: [],
      },
      {
        id: "ex-washer",
        kind: "appliance",
        name: "Washing machine",
        room: "Utility room",
        location: "Utility room",
        brand: "Bosch",
        model: "Series 4",
        photoUrl: art("washer"),
        photographed: daysFromNow(-20),
        steps: ["Open the flap, bottom right", "Drain with the small hose", "Clean the pump filter"],
        items: [],
      },
    ],
    reminders: [
      { id: "ex-smoke", title: "Smoke alarm batteries", due: daysFromNow(12), category: "safety" },
      { id: "ex-service", title: "Boiler service", due: daysFromNow(46), category: "service", recordId: "ex-boiler" },
    ],
  };
}
