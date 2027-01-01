import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiJson, SAFETY_RULES } from "@/lib/gemini";
import { demoAsk } from "@/lib/demoResponses";
import type { AskResult, HouseRecord, Reminder } from "@/lib/types";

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

  // Photos and item positions are no use to a text answer.
  const house = {
    records: records.map(({ photoId, photoUrl, items, ...r }) => ({ ...r, items: items.map((i) => i.name) })),
    reminders: Array.isArray(body.reminders) ? body.reminders : [],
  };

  const prompt = `You are Housemate, a practical home agent. Answer the homeowner's question using the house details below where relevant, naming their actual appliances, models and locations. If the answer isn't there, say what to photograph, and give safe general guidance.

House (JSON):
${JSON.stringify(house).slice(0, 20000)}

Question: "${question}"

Return ONLY JSON in exactly this shape:
{
  "title": "the answer in 6 words or fewer",
  "answer": "one or two short sentences",
  "steps": ["short next steps in order, max 4"],
  "safety": "one short safety warning if relevant, else empty string",
  "sources": ["ids of the records you used"]
}

${SAFETY_RULES}`;

  try {
    const result = await geminiJson<Partial<AskResult>>([{ text: prompt }]);
    const ids = new Set(records.map((r) => r.id));
    return NextResponse.json({
      demo: false,
      title: result.title || "Here’s what I found",
      answer: result.answer ?? "I couldn’t work that out from your home.",
      steps: Array.isArray(result.steps) ? result.steps : [],
      safety: result.safety || undefined,
      sources: Array.isArray(result.sources) ? result.sources.filter((id) => ids.has(id)) : [],
    } satisfies AskResult);
  } catch (err) {
    console.error("ask failed", err);
    return NextResponse.json({ error: "Couldn’t answer just now. Please try again." }, { status: 502 });
  }
}
