import type { AnalyseResult, AskResult, CloseupResult, HouseRecord } from "./types";

/**
 * Clearly-labelled sample responses used when GEMINI_API_KEY is not set.
 * With a key set, the same routes call the Gemini API instead.
 */

export function demoAnalyse(room: string): AnalyseResult {
  return {
    demo: true,
    kind: "place",
    name: "Bits drawer",
    location: `${room || "Kitchen"}, drawer`,
    confidence: "high",
    details: [],
    readings: [],
    steps: [],
    items: [
      { name: "Spare batteries (AA & AAA)" },
      { name: "Spare house keys" },
      { name: "USB-C cable" },
      { name: "Electrical tape" },
    ],
    others: [],
    issues: [],
    reminders: [],
  };
}

export const demoCloseup = (): CloseupResult => ({ demo: true, confidence: "low", details: [], readings: [] });

export function demoAsk(question: string, records: HouseRecord[]): AskResult {
  const q = question.toLowerCase();
  const answer = (
    title: string,
    text: string,
    steps: string[],
    source?: HouseRecord,
    safety?: string
  ): AskResult => ({ demo: true, title, answer: text, steps, safety, sources: source ? [source.id] : [] });
  const utility = (kind: string) => records.find((r) => r.utilityKind === kind);
  const where = (r?: HouseRecord) => r?.location || "not photographed yet";

  if (/(leak|flood|ceiling|burst|drip|water (is )?(coming|everywhere|pouring))/.test(q)) {
    const stopcock = utility("stopcock");
    return answer(
      "Turn the water off first",
      `Your stopcock: ${where(stopcock)}.`,
      ["Turn the stopcock clockwise", "Switch off electrics near the water", "Call a plumber"],
      stopcock,
      "Don’t touch switches or sockets with wet hands."
    );
  }
  if (/(boiler|heating|hot water|radiator)/.test(q)) {
    const boiler = records.find((r) => /boiler/i.test(r.name));
    return answer(
      "Check the pressure first",
      `Your ${boiler?.model ?? "boiler"} should read between 1 and 1.5 bar when cold.`,
      ["Read the gauge on the front of the boiler", "Below 1 bar? Top up with the filling loop", "Hold reset for 3 seconds"],
      boiler,
      "Still no hot water? Call a Gas Safe engineer. Don’t open the boiler casing."
    );
  }
  if (/(fuse|trip|power|electric|socket|lights)/.test(q)) {
    const fusebox = utility("fusebox");
    return answer(
      "Check the fuse box",
      `Your fuse box: ${where(fusebox)}.`,
      ["Unplug appliances on that circuit", "Flip the tripped switch back on", "Trips again? Call an electrician"],
      fusebox,
      "Fixed wiring must be done by a qualified electrician."
    );
  }
  return answer(
    "I need a Gemini key",
    "This is a sample answer. Try asking about your boiler, a leak or a tripped switch.",
    []
  );
}
