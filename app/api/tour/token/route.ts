import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import { geminiConfigured, geminiFailure, geminiLiveModel, geminiLiveToken } from "@/lib/gemini";
import { overLimit } from "@/lib/limits";
import { sessionSetup } from "@/lib/live";
import { fromOwnPage } from "@/lib/ownPage";

declare global {
  interface CloudflareEnv {
    /** Set up in wrangler.jsonc. */
    TOUR_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  }
}

/** A few tokens a minute each. Outside Cloudflare, or if the limiter fails, everyone is let through. */
async function withinLimit(req: NextRequest): Promise<boolean> {
  let limiter: CloudflareEnv["TOUR_LIMITER"];
  try {
    limiter = getCloudflareContext().env.TOUR_LIMITER;
  } catch {
    return true; // not running on Cloudflare
  }
  if (!limiter) return true;
  try {
    return (await limiter.limit({ key: req.headers.get("cf-connecting-ip") ?? "unknown" })).success;
  } catch (err) {
    console.error("tour rate limit failed", err);
    return true;
  }
}

/** A short-lived token for one live session. The API key itself stays here. */
export async function POST(req: NextRequest) {
  if (!fromOwnPage(req)) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }
  if (!(await withinLimit(req))) {
    return NextResponse.json({ error: "Too many tries. Wait a minute." }, { status: 429 });
  }
  if (!geminiConfigured()) {
    return NextResponse.json({ error: "Talking it through needs a Gemini key." }, { status: 503 });
  }

  const refused = await overLimit(req);
  if (refused) return refused;

  const model = geminiLiveModel();
  try {
    const token = await geminiLiveToken(sessionSetup(model));
    return NextResponse.json({ token, model }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("live token failed", err);
    const { error, status } = geminiFailure(err, "Couldn’t start listening. Please try again.");
    return NextResponse.json({ error }, { status });
  }
}
