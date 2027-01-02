import { NextRequest } from "next/server";
import { googleConfigured } from "@/lib/auth";
import { cookieOptions, redirect, redirectUri, STATE_COOKIE, toSignIn } from "@/lib/authRoutes";

/** Off to Google to choose an account. */
export async function GET(req: NextRequest) {
  const demo = req.nextUrl.searchParams.get("demo");
  if (!googleConfigured()) return toSignIn(demo);

  const state = crypto.randomUUID();
  const res = redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      redirect_uri: redirectUri(req),
      response_type: "code",
      scope: "openid email",
      prompt: "select_account",
      state,
    })}`
  );
  res.cookies.set(STATE_COOKIE, `${state}:${demo ?? ""}`, { ...cookieOptions(req), maxAge: 600 });
  return res;
}
