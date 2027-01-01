import type {
  AnalyseResult,
  AskResult,
  HouseProfile,
  TriageResult,
} from "./types";

/**
 * Clearly-labelled demo-mode fallbacks used when GEMINI_API_KEY is not set,
 * so the prototype is fully clickable for judges and reviewers.
 * With a key set, the same routes call the Gemini API at runtime instead.
 */

export function demoAnalyse(photoType: string): AnalyseResult {
  const base: AnalyseResult = {
    demo: true,
    summary: "Demo mode: sample extraction (set GEMINI_API_KEY for real photo analysis).",
    appliances: [],
    utilities: [],
    items: [],
    issues: [],
    reminders: [],
    confidenceNotes: "Demo data — not read from your photo.",
  };

  if (photoType === "appliance") {
    return {
      ...base,
      summary: "Demo mode: this looks like a boiler front panel with a pressure gauge and error display.",
      appliances: [
        {
          name: "Combi boiler",
          brand: "Worcester Bosch",
          model: "Greenstar 30i (demo)",
          location: "Kitchen cupboard",
          notes: "Pressure 0.8 bar — slightly low. Reset button visible on the panel.",
          howTo: [
            "Top up pressure to 1–1.5 bar using the filling loop",
            "Press reset once and wait for ignition",
            "If the error returns, note the code and call a Gas Safe engineer",
          ],
        },
      ],
      reminders: [
        {
          title: "Boiler annual service",
          due: new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10),
          detail: "Book a Gas Safe engineer",
          category: "service",
        },
      ],
    };
  }

  if (photoType === "utility") {
    return {
      ...base,
      summary: "Demo mode: stopcock and pipework under a sink.",
      utilities: [
        {
          kind: "stopcock",
          label: "Stopcock (mains water off)",
          location: "Under the kitchen sink, left-hand side",
          notes: "Red wheel valve — turn clockwise to shut off the water.",
        },
      ],
    };
  }

  if (photoType === "drawer") {
    return {
      ...base,
      summary: "Demo mode: a kitchen drawer with batteries, keys, tape and cables.",
      items: [
        { name: "Spare batteries (AA & AAA)", location: "Kitchen drawer", detail: "Small tub, left side" },
        { name: "Spare house keys", location: "Kitchen drawer", detail: "Hook at the back" },
        { name: "Electrical tape & cable ties", location: "Kitchen drawer", detail: "Front right corner" },
        { name: "USB-C cable", location: "Kitchen drawer", detail: "Coiled next to the batteries" },
      ],
    };
  }

  if (photoType === "problem") {
    return {
      ...base,
      summary: "Demo mode: damp patch with early mould on a ceiling corner.",
      issues: [
        {
          title: "Damp patch on ceiling",
          location: "Bathroom ceiling corner",
          urgency: "monitor",
          likelyCause: "Condensation and weak extraction rather than an active leak.",
          steps: [
            "Ventilate after showers and wipe the patch down",
            "Photograph weekly to check whether it grows",
            "If it spreads, have the extractor fan and insulation above checked",
          ],
          tools: ["Mould spray", "Step ladder"],
          costBand: "£0–£30 DIY",
          safety: "Keep ceiling electrics dry; do not open the ceiling.",
        },
      ],
    };
  }

  // room
  return {
    ...base,
    summary: "Demo mode: a living room with a thermostat, sideboard and storage drawers.",
    appliances: [
      {
        name: "Thermostat",
        brand: "Hive",
        location: "Hallway wall",
        notes: "Controls heating; batteries last about a year.",
      },
    ],
    items: [
      { name: "TV remotes", location: "Living room sideboard drawer" },
      { name: "USB-C charger & cable", location: "Living room sideboard drawer" },
    ],
    reminders: [
      {
        title: "Smoke alarm batteries",
        due: new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10),
        detail: "Hall and landing alarms",
        category: "safety",
      },
    ],
  };
}

export function demoAsk(question: string, profile: HouseProfile): AskResult {
  const q = question.toLowerCase();
  const find = (kind: string) => profile.utilities.find((u) => u.kind === kind);
  const itemMatch = profile.items.find((i) =>
    q.includes(i.name.toLowerCase().split(" ")[0]) ||
    i.name.toLowerCase().split(/[\s&()]+/).some((w) => w.length > 3 && q.includes(w))
  );

  if (/(water|leak|flood|ceiling|burst|drip)/.test(q)) {
    const stopcock = find("stopcock");
    return {
      demo: true,
      answer: `Turn the water off first. Your stopcock is ${stopcock?.location ?? "not recorded yet — add a photo of it"}. Then switch off electrics in the affected area if water is near lights or sockets.`,
      steps: [
        `Shut the stopcock (${stopcock?.location ?? "location unknown"}) — clockwise`,
        "Turn off the boiler and any electrics below the leak",
        "Catch water in buckets, move valuables, take photos for insurance",
        "Call a plumber; if it's a burst main or you can't stop it, call your water company",
      ],
      safety: "Do not touch light switches or sockets with wet hands or standing water nearby.",
      groundedIn: stopcock ? [`Stopcock: ${stopcock.location}`] : [],
    };
  }

  if (/(boiler|heating|error|radiator|no hot water)/.test(q)) {
    const boiler = profile.appliances.find((a) => /boiler/i.test(a.name));
    return {
      demo: true,
      answer: `Your boiler is a ${boiler?.brand ?? ""} ${boiler?.model ?? "boiler"} in the ${boiler?.location ?? "house"}. Most lockouts are low pressure or a simple reset.`,
      steps: boiler?.howTo ?? [
        "Check the pressure gauge (1–1.5 bar when cold)",
        "Reset once using the front-panel button",
        "Note any error code before calling an engineer",
      ],
      safety: "Never open the boiler casing. Gas work must be done by a Gas Safe registered engineer.",
      groundedIn: boiler ? [`${boiler.brand} ${boiler.model} — ${boiler.location}`] : [],
    };
  }

  if (/(fuse|trip|power|electric|socket|lights out)/.test(q)) {
    const fusebox = find("fusebox");
    return {
      demo: true,
      answer: `Your fuse box is ${fusebox?.location ?? "not recorded yet"}. If a switch has tripped, unplug the likely culprit appliance first, then flip the switch back on.`,
      steps: [
        "Unplug appliances on the affected circuit",
        `Open the fuse box (${fusebox?.location ?? "location unknown"}) and reset the tripped switch`,
        "Plug things back in one at a time to find the faulty item",
        "If it trips again immediately, leave it off and call an electrician",
      ],
      safety: "Fixed wiring and consumer-unit work must be done by a qualified electrician.",
      groundedIn: fusebox ? [`Fuse box: ${fusebox.location}`] : [],
    };
  }

  if (itemMatch || /(where|find|lost)/.test(q)) {
    if (itemMatch) {
      return {
        demo: true,
        answer: `${itemMatch.name} — last seen in the ${itemMatch.location}${itemMatch.detail ? ` (${itemMatch.detail})` : ""}.`,
        steps: [`Check the ${itemMatch.location} first`, "If it's not there, add a fresh photo of the drawer so I can re-index it"],
        groundedIn: [`${itemMatch.name}: ${itemMatch.location}`],
      };
    }
    return {
      demo: true,
      answer: "I don't have that in the house index yet. Add a photo of the drawer, shelf or cupboard it lives in and I'll catalogue it.",
      steps: ["Use 'Add photos' with type 'Drawer / shelf'"],
      groundedIn: [],
    };
  }

  return {
    demo: true,
    answer:
      "Demo mode: I can answer from the demo house profile — try asking where the spare batteries are, what to do about a boiler error, or what to do if water comes through the ceiling. Set GEMINI_API_KEY for full Gemini answers.",
    steps: [],
    groundedIn: [`${profile.appliances.length} appliances, ${profile.items.length} indexed items, ${profile.utilities.length} utilities on file`],
  };
}

export function demoTriage(description: string): TriageResult {
  const d = description.toLowerCase();

  if (/(gas|smell)/.test(d)) {
    return {
      demo: true,
      title: "Possible gas leak",
      urgency: "urgent",
      likelyCause: "A gas smell must always be treated as a leak until proven otherwise.",
      steps: [
        "Leave the house now — do not touch light switches or phones inside",
        "Call the gas emergency line from outside (0800 111 999 in the UK)",
        "Do not re-enter until told it is safe",
      ],
      tools: [],
      costBand: "Emergency call-out is free",
      safety: "Gas work must only be done by a Gas Safe registered engineer.",
      callProfessionalIf: "Immediately — this is always a professional job.",
    };
  }

  if (/(leak|drip|water|flood|burst)/.test(d)) {
    return {
      demo: true,
      title: "Water leak",
      urgency: "professional",
      likelyCause: "A failed joint, valve or appliance hose. Small drips often come from compression fittings.",
      steps: [
        "Turn off the stopcock if water is flowing",
        "Dry the area and watch where the first bead of water forms",
        "Tighten a weeping compression nut a quarter-turn — no more",
        "If it persists, book a plumber before it damages floors or ceilings",
      ],
      tools: ["Adjustable spanner", "Bucket and towels", "Torch"],
      costBand: "£0 DIY tightening; £80–£200 plumber visit",
      safety: "Keep water away from electrics. Switch off affected circuits at the fuse box.",
      callProfessionalIf: "Water is coming through a ceiling, near electrics, or you cannot isolate it.",
    };
  }

  if (/(crack)/.test(d)) {
    return {
      demo: true,
      title: "Wall crack",
      urgency: "monitor",
      likelyCause: "Hairline cracks under 1mm are usually plaster shrinkage or seasonal movement, not subsidence.",
      steps: [
        "Mark the ends with pencil and date them",
        "Photograph with a coin for scale; re-check in a month",
        "Fill and paint once you are sure it is stable",
      ],
      tools: ["Pencil", "Filler", "Sandpaper"],
      costBand: "£5–£20 DIY",
      safety: "Cracks wider than 5mm, diagonal cracks near doors/windows, or sticking doors need a surveyor.",
      callProfessionalIf: "The crack grows, exceeds 5mm, or doors/windows start sticking.",
    };
  }

  if (/(mould|damp|condensation)/.test(d)) {
    return {
      demo: true,
      title: "Damp / mould patch",
      urgency: "diy",
      likelyCause: "Condensation on a cold surface, often with weak ventilation.",
      steps: [
        "Clean with mould spray and ventilate the room",
        "Check the extractor fan actually extracts (tissue test)",
        "Keep furniture a few cm off external walls",
        "Monitor weekly with photos",
      ],
      tools: ["Mould spray", "Cloth", "Step ladder"],
      costBand: "£10–£30 DIY; £80–£150 fan replacement",
      safety: "Wear gloves and ventilate when using mould spray. Keep electrics dry.",
      callProfessionalIf: "It returns quickly, covers a large area, or anyone has breathing problems.",
    };
  }

  return {
    demo: true,
    title: "Home issue (demo assessment)",
    urgency: "monitor",
    likelyCause: "Demo mode: set GEMINI_API_KEY for a real photo-based assessment.",
    steps: [
      "Photograph it with something for scale",
      "Check whether it is changing over a week",
      "If in doubt, get a tradesperson to look before it gets worse",
    ],
    tools: ["Phone camera", "Torch"],
    costBand: "Unknown until assessed",
    safety: "Gas, fixed electrics and structural issues always need a qualified professional.",
    callProfessionalIf: "It involves gas, electrics, structure, or active water ingress.",
  };
}
