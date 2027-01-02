import { NextRequest, NextResponse } from "next/server";
import { demoKeyMatches, openToAll, readSession, SESSION_COOKIE } from "@/lib/auth";
import { fromOwnPage } from "@/lib/ownPage";
import { signInPage } from "@/lib/signInPage";

/**
 * With Google sign-in set up, nothing but signing in is open to anyone else. Without it the
 * site is open, and the daily limits are what stop strangers spending the Gemini key.
 * (Next calls this "proxy" now, but OpenNext on Cloudflare only runs the middleware form.)
 */
export async function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  if (pathname.startsWith("/auth/")) return NextResponse.next();
  if (await readSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (openToAll()) {
    // Without a session cookie to hold them back, other sites' pages could call the API
    // through a visitor's browser. Scripts send no Origin and are left to the limits.
    if (pathname.startsWith("/api/") && req.headers.has("origin") && !fromOwnPage(req)) {
      return NextResponse.json({ error: "Not allowed" }, { status: 403 });
    }
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Reload the page and sign in." }, { status: 401 });
  }

  const demo = searchParams.get("demo");
  return new NextResponse(signInPage(demoKeyMatches(demo) ? demo : null, searchParams.get("error")), {
    status: 401,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "same-origin",
    },
  });
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
