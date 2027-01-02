import { NextRequest } from "next/server";
import { approved, decode, googleConfigured, SESSION_SECONDS } from "@/lib/auth";
import { redirectUri, signedIn, STATE_COOKIE, toSignIn } from "@/lib/authRoutes";

/**
 * Swap the code for Google's ID token. It comes straight from Google over HTTPS, in return
 * for our client secret, so its claims are checked here but not its signature.
 */
async function verifiedEmail(code: string, redirect: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirect,
      grant_type: "authorization_code",
    }).toString(),
  });
  if (!res.ok) throw new Error(`Google token exchange failed: ${res.status}`);
  const { id_token } = (await res.json()) as { id_token?: string };
  const claims = JSON.parse(new TextDecoder().decode(decode(id_token!.split(".")[1])));
  const ours =
    ["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) &&
    claims.aud === process.env.GOOGLE_CLIENT_ID &&
    claims.exp > Date.now() / 1000;
  if (!ours || claims.email_verified !== true || typeof claims.email !== "string") {
    throw new Error("Google ID token not accepted");
  }
  return claims.email.toLowerCase();
}

export async function GET(req: NextRequest) {
  const [state, ...rest] = (req.cookies.get(STATE_COOKIE)?.value ?? "").split(":");
  const demo = rest.join(":");
  const params = req.nextUrl.searchParams;

  const done = await (async () => {
    // They pressed Cancel at Google.
    if (params.get("error") === "access_denied") return toSignIn(demo);
    const code = params.get("code");
    if (!googleConfigured() || !code || !state || params.get("state") !== state) return toSignIn(demo, "failed");
    try {
      const email = await verifiedEmail(code, redirectUri(req));
      if (!approved(email)) return toSignIn(demo, "refused");
      return await signedIn(req, { kind: "google", email, exp: Date.now() / 1000 + SESSION_SECONDS.google });
    } catch (err) {
      console.error("sign-in failed", err);
      return toSignIn(demo, "failed");
    }
  })();
  done.cookies.delete(STATE_COOKIE);
  return done;
}
