import { NextRequest, NextResponse } from "next/server";

/**
 * One shared password in front of the whole site, so strangers can't spend the Gemini key.
 * Set SITE_PASSWORD to turn it on; without it the site is open.
 * (Next calls this "proxy" now, but OpenNext on Cloudflare only runs the middleware form.)
 */
const COOKIE = "housemate_pass";
const DAYS = 30;

/** What the cookie holds, so the password itself isn't stored in the browser. */
async function passFor(password: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`housemate:${password}`));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function middleware(req: NextRequest) {
  const password = process.env.SITE_PASSWORD;
  if (!password) return NextResponse.next();

  const pass = await passFor(password);
  if (req.cookies.get(COOKIE)?.value === pass) return NextResponse.next();

  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Reload the page and enter the password." }, { status: 401 });
  }

  if (pathname === "/login" && req.method === "POST") {
    const form = await req.formData().catch(() => null);
    const tried = form?.get("password");
    if (typeof tried !== "string" || (await passFor(tried)) !== pass) return page(true);
    const home = req.nextUrl.clone();
    home.pathname = "/";
    home.search = "";
    const res = NextResponse.redirect(home, 303);
    res.cookies.set(COOKIE, pass, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.nextUrl.protocol === "https:",
      maxAge: DAYS * 24 * 60 * 60,
      path: "/",
    });
    return res;
  }

  return page(false);
}

/** Self-contained, as the app's own styles are behind the password too. */
function page(wrong: boolean) {
  const html = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#f4f6fb">
<title>Housemate</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { min-height: 100dvh; display: grid; place-items: center; padding: 16px; background: #f4f6fb; color: #121a2b; font: 16px/1.4 ui-rounded, "Segoe UI", system-ui, sans-serif; }
  form { width: 100%; max-width: 320px; display: flex; flex-direction: column; gap: 12px; }
  h1 { font-size: 24px; text-align: center; margin-bottom: 8px; }
  input, button { height: 52px; border-radius: 999px; font: inherit; padding: 0 20px; }
  input { border: 1px solid #838da3; background: #fff; color: inherit; }
  button { border: 0; background: #2352d9; color: #fff; font-weight: 800; cursor: pointer; }
  p { color: #b3352b; text-align: center; }
  :focus-visible { outline: 3px solid #2352d9; outline-offset: 2px; }
</style>
</head>
<body>
<form method="post" action="/login">
  <h1>Housemate</h1>
  <input type="password" name="password" placeholder="Password" aria-label="Password" autocomplete="current-password" required autofocus>
  <button>Enter</button>
  ${wrong ? '<p role="alert">Wrong password</p>' : ""}
</form>
</body>
</html>`;
  return new NextResponse(html, {
    status: 401,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
