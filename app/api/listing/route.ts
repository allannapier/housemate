import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiFailure, geminiJson } from "@/lib/gemini";
import { overLimit } from "@/lib/limits";
import { listingPrompt, listingSchema, parseListing, readFacts, sampleListing } from "@/lib/listing";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  const facts = readFacts(body);
  if (!facts.rooms.length) return NextResponse.json({ error: "Add a room first." }, { status: 400 });

  if (!geminiConfigured()) return NextResponse.json(sampleListing(facts));

  const refused = await overLimit(req);
  if (refused) return refused;

  try {
    const result = await geminiJson<unknown>([{ text: listingPrompt(facts) }], listingSchema);
    return NextResponse.json(parseListing(result));
  } catch (err) {
    console.error("listing failed", err);
    const { error, status } = geminiFailure(err, "Couldn’t write the listing. Please try again.");
    return NextResponse.json({ error }, { status });
  }
}
