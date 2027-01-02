/** Who a saved-home request is from, and where their home is kept. */
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import { ACCOUNT_HEADER } from "./accountHeader";
import { openForDevelopment, readSession, SESSION_COOKIE } from "./auth";
import { homeOf, type Bucket } from "./homeStore";
import type { Database } from "./limits";

declare global {
  interface CloudflareEnv {
    /** Set up in wrangler.jsonc. */
    PHOTOS?: Bucket;
  }
}

export const refuse = (error: string, status: number) => NextResponse.json({ error }, { status });
export const unavailable = () => refuse("Saving online isn’t available just now.", 503);

/**
 * The home is always worked out from the signed session, never from anything the browser
 * says, so one account can't reach another's.
 */
export async function savedHome(
  req: NextRequest
): Promise<{ db: Database; photos: Bucket; homeId: string } | NextResponse> {
  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return openForDevelopment() ? unavailable() : refuse("Reload the page and sign in.", 401);
  if (session.kind !== "google") return refuse("A demo isn’t saved online.", 403);
  const email = session.email.toLowerCase();
  // A page left open from before someone else signed in must not write into their home.
  if (req.headers.get(ACCOUNT_HEADER) !== encodeURIComponent(email)) {
    return refuse("Reload the page.", 409);
  }

  let env: CloudflareEnv;
  try {
    env = getCloudflareContext().env;
  } catch {
    return unavailable(); // not running on Cloudflare
  }
  const { DB: db, PHOTOS: photos } = env;
  if (!db || !photos) return unavailable();
  try {
    return { db, photos, homeId: await homeOf(db, email) };
  } catch (err) {
    console.error("couldn’t open the saved home", err);
    return unavailable();
  }
}
