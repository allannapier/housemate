import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiFailure, geminiJson } from "@/lib/gemini";
import { demoAsk } from "@/lib/demoResponses";
import { overLimit } from "@/lib/limits";
import { parseAsk } from "@/lib/analysis";
import { askPrompt } from "@/lib/prompts";
import { askSchema } from "@/lib/schemas";
import type { HouseRecord, Reminder } from "@/lib/types";

export async function POST(req: NextRequest) {
  let body: { question?: string; records?: HouseRecord[]; reminders?: Reminder[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const question = typeof body.question === "string" ? body.question.trim().slice(0, 1000) : "";
  if (!question) {
    return NextResponse.json({ error: "No question provided" }, { status: 400 });
  }
  const records = body.records;
  if (!Array.isArray(records) || !records.every((r) => r && Array.isArray(r.items))) {
    return NextResponse.json({ error: "House details missing" }, { status: 400 });
  }

  if (!geminiConfigured()) {
    return NextResponse.json(demoAsk(question, records));
  }

  const refused = await overLimit(req);
  if (refused) return refused;

  const reminders = Array.isArray(body.reminders) ? body.reminders : [];
  const today = new Date().toISOString().slice(0, 10);

  try {
    const result = await geminiJson<unknown>([{ text: askPrompt(question, records, reminders, today) }], askSchema);
    return NextResponse.json(parseAsk(result, new Set(records.map((r) => r.id))));
  } catch (err) {
    console.error("ask failed", err);
    const { error, status } = geminiFailure(err, "Couldn’t answer just now. Please try again.");
    return NextResponse.json({ error }, { status });
  }
}
