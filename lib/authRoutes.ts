/** What the /auth routes share. */
import { NextRequest, NextResponse } from "next/server";
import { demoKeyMatches, SESSION_COOKIE, SESSION_SECONDS, signSession, type Session } from "./auth";

/** Holds the OAuth state, and the demo key to come back with, while at Google. */
export const STATE_COOKIE = "housemate_oauth";

export const cookieOptions = (req: NextRequest) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: req.nextUrl.protocol === "https:",
  path: "/",
});

/** Must match an authorised redirect URI on the Google client. */
export function redirectUri(req: NextRequest): string {
  const host = req.headers.get("host") ?? req.nextUrl.host;
  return `${req.nextUrl.protocol}//${host}/auth/google/callback`;
}

export const redirect = (location: string) =>
  new NextResponse(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });

/** Back to the sign-in screen, keeping the Demo button for someone who came by the demo link. */
export function toSignIn(demoKey?: string | null, error?: "refused" | "failed"): NextResponse {
  const query = new URLSearchParams();
  if (demoKeyMatches(demoKey)) query.set("demo", demoKey);
  if (error) query.set("error", error);
  return redirect(query.size ? `/?${query}` : "/");
}

export async function signedIn(req: NextRequest, session: Session): Promise<NextResponse> {
  const res = redirect("/");
  res.cookies.set(SESSION_COOKIE, await signSession(session), {
    ...cookieOptions(req),
    // A demo ends when the browser is closed.
    maxAge: session.kind === "google" ? SESSION_SECONDS.google : undefined,
  });
  return res;
}
