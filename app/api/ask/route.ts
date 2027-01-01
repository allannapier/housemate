import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiJson, SAFETY_RULES } from "@/lib/gemini";
import { demoAsk } from "@/lib/demoResponses";
import type { AskResult, HouseProfile } from "@/lib/types";

export async function POST(req: NextRequest) {
  let body: { question?: string; profile?: HouseProfile };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const question = typeof body.question === "string" ? body.question.trim().slice(0, 1000) : "";
  if (!question) {
    return NextResponse.json({ error: "No question provided" }, { status: 400 });
  }
  const profile = body.profile;
  if (!profile || !Array.isArray(profile.appliances) || !Array.isArray(profile.items)) {
    return NextResponse.json({ error: "House profile missing" }, { status: 400 });
  }

  if (!geminiConfigured()) {
    return NextResponse.json(demoAsk(question, profile));
  }

  const prompt = `You are Housemate, a practical home agent. Answer the homeowner's question using ONLY the house profile below where it is relevant — refer to their actual appliances, models and locations by name. If the profile does not contain the answer, say what photo or detail would help, and give safe general guidance.

House profile (JSON):
${JSON.stringify(profile).slice(0, 12000)}

Question: "${question}"

Return ONLY JSON in exactly this shape:
{
  "answer": "direct, friendly answer in 2-4 sentences, grounded in the profile",
  "steps": ["concrete next steps, in order, max 6"],
  "safety": "safety warning if relevant, else empty string",
  "groundedIn": ["short facts from the profile you used, e.g. 'Stopcock: under kitchen sink'"]
}

${SAFETY_RULES}`;

  try {
    const result = await geminiJson<Omit<AskResult, "demo">>([{ text: prompt }]);
    return NextResponse.json({
      demo: false,
      answer: result.answer ?? "I could not work that out from the house profile.",
      steps: result.steps ?? [],
      safety: result.safety,
      groundedIn: result.groundedIn ?? [],
    } satisfies AskResult);
  } catch (err) {
    console.error("ask failed", err);
    return NextResponse.json(
      { error: "The home agent could not answer just now. Please try again." },
      { status: 502 }
    );
  }
}
