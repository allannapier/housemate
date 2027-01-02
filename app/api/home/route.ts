import { NextRequest, NextResponse } from "next/server";
import { refuse, savedHome, unavailable } from "@/lib/account";
import { saveHome, validChanges } from "@/lib/homeStore";

/** Apply what a device changed and send back the whole home. Sending no changes just reads it. */
export async function POST(req: NextRequest) {
  const home = await savedHome(req);
  if (home instanceof NextResponse) return home;
  const body = await req.json().catch(() => null);
  if (!validChanges(body)) return refuse("That couldn’t be saved.", 400);
  try {
    const entries = await saveHome(home.db, home.photos, home.homeId, body);
    return NextResponse.json(entries, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("couldn’t save the home", err);
    return unavailable();
  }
}
