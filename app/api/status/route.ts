import { NextResponse } from "next/server";
import { geminiConfigured, geminiModel } from "@/lib/gemini";

export async function GET() {
  return NextResponse.json({
    geminiConfigured: geminiConfigured(),
    model: geminiConfigured() ? geminiModel() : null,
    mode: geminiConfigured() ? "gemini" : "demo",
  });
}
