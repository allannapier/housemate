import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiJson, SAFETY_RULES } from "@/lib/gemini";
import { demoTriage } from "@/lib/demoResponses";
import type { TriageResult } from "@/lib/types";

const MAX_BASE64_CHARS = 8_000_000;

export async function POST(req: NextRequest) {
  let body: { imageBase64?: string; mimeType?: string; description?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const description =
    typeof body.description === "string" ? body.description.trim().slice(0, 1000) : "";
  const hasImage = typeof body.imageBase64 === "string" && body.imageBase64.length > 0;

  if (!hasImage && !description) {
    return NextResponse.json(
      { error: "Add a photo or describe the problem" },
      { status: 400 }
    );
  }
  if (hasImage && body.imageBase64!.length > MAX_BASE64_CHARS) {
    return NextResponse.json({ error: "Image too large (max ~6MB)" }, { status: 413 });
  }
  const mimeType = body.mimeType ?? "image/jpeg";
  if (hasImage && !/^image\/(jpeg|png|webp|heic|heif)$/.test(mimeType)) {
    return NextResponse.json({ error: "Unsupported image type" }, { status: 400 });
  }

  if (!geminiConfigured()) {
    return NextResponse.json(demoTriage(description || "photo of a home problem"));
  }

  const prompt = `You are Housemate's home triage. Assess this household problem${hasImage ? " from the photo" : ""}${description ? ` — homeowner says: "${description}"` : ""}.

Return ONLY JSON in exactly this shape:
{
  "title": "short name for the problem",
  "urgency": "monitor|diy|professional|urgent",
  "likelyCause": "most likely cause, with uncertainty stated",
  "steps": ["what to do now, in order, max 6"],
  "tools": ["tools/materials needed if DIY"],
  "costBand": "rough UK cost band, labelled as an estimate",
  "safety": "key safety warning",
  "callProfessionalIf": "the red flags that mean stop and call a professional"
}

Urgency meanings: monitor = watch it; diy = safe for a competent homeowner; professional = book a tradesperson; urgent = act now (active leak, gas smell, electrical danger).

${SAFETY_RULES}`;

  const parts: { text?: string; inline_data?: { mime_type: string; data: string } }[] = [
    { text: prompt },
  ];
  if (hasImage) {
    parts.push({ inline_data: { mime_type: mimeType, data: body.imageBase64! } });
  }

  try {
    const result = await geminiJson<Omit<TriageResult, "demo">>(parts);
    return NextResponse.json({
      demo: false,
      title: result.title ?? "Home issue",
      urgency: result.urgency ?? "monitor",
      likelyCause: result.likelyCause ?? "",
      steps: result.steps ?? [],
      tools: result.tools ?? [],
      costBand: result.costBand ?? "",
      safety: result.safety ?? "",
      callProfessionalIf: result.callProfessionalIf ?? "",
    } satisfies TriageResult);
  } catch (err) {
    console.error("triage failed", err);
    return NextResponse.json(
      { error: "Triage failed. Please try again, or describe the problem in words." },
      { status: 502 }
    );
  }
}
