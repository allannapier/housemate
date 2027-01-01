import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiFailure, geminiLiveModel, geminiLiveToken } from "@/lib/gemini";
import { sessionSetup } from "@/lib/live";

/** Browsers send Origin on every POST, so this keeps other sites' pages from using our key. */
function fromOwnPage(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin || !URL.canParse(origin)) return false;
  return new URL(origin).host === (req.headers.get("host") ?? req.nextUrl.host);
}

/** A short-lived token for one live tour. The API key itself stays here. */
export async function POST(req: NextRequest) {
  if (!fromOwnPage(req)) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }
  if (!geminiConfigured()) {
    return NextResponse.json({ error: "The tour needs a Gemini key." }, { status: 503 });
  }

  const model = geminiLiveModel();
  try {
    const token = await geminiLiveToken(sessionSetup(model));
    return NextResponse.json({ token, model }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("tour token failed", err);
    const { error, status } = geminiFailure(err, "Couldn’t start the tour. Please try again.");
    return NextResponse.json({ error }, { status });
  }
}
