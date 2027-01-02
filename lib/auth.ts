/**
 * Who may use the site. With no Google sign-in client set up, anyone may, within the daily
 * limits. With one, a session is needed: a signed cookie for either an approved Google
 * account, or a demo started from the private demo link.
 *
 * GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET  the Google sign-in client
 * ALLOWED_EMAILS                           who may sign in, separated by commas
 * DEMO_KEY                                 the secret part of the demo link, /?demo=<key>
 */
export const SESSION_COOKIE = "housemate_session";

const DAY = 24 * 60 * 60;
export const SESSION_SECONDS = { google: 30 * DAY, demo: DAY };

export type Session =
  | { kind: "google"; email: string; exp: number }
  /** `id` is new on every tap on Demo, so each starts with an empty home. */
  | { kind: "demo"; id: string; exp: number };

export const googleConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

/** Nobody could sign in, so nobody is asked to. */
export const openToAll = () => !googleConfigured();

export function approved(email: string): boolean {
  const list = (process.env.ALLOWED_EMAILS ?? "").toLowerCase().split(/[\s,;]+/);
  return !!email && list.includes(email.toLowerCase());
}

export const demoKeyMatches = (key: unknown): key is string =>
  !!process.env.DEMO_KEY && !!process.env.GOOGLE_CLIENT_SECRET && key === process.env.DEMO_KEY;

/**
 * Sessions are signed with the Google client secret. A demo's also depends on the demo key,
 * so changing the link ends every demo.
 */
async function hmacKey(kind: unknown): Promise<CryptoKey | null> {
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  const demo = process.env.DEMO_KEY;
  if (!secret) return null;
  const material = kind === "google" ? `google:${secret}` : kind === "demo" && demo ? `demo:${secret}:${demo}` : null;
  if (!material) return null;
  return crypto.subtle.importKey("raw", new TextEncoder().encode(material), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const decode = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export async function signSession(session: Session): Promise<string> {
  const key = await hmacKey(session.kind);
  if (!key) throw new Error("Sign-in isn’t set up");
  const body = encode(new TextEncoder().encode(JSON.stringify(session)));
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return `${body}.${encode(new Uint8Array(signature))}`;
}

/** The session in a cookie, if it is genuine, in date and still allowed. */
export async function readSession(token: string | undefined): Promise<Session | null> {
  const [body, signature] = token?.split(".") ?? [];
  if (!body || !signature) return null;
  try {
    const session = JSON.parse(new TextDecoder().decode(decode(body))) as Session;
    const key = await hmacKey(session.kind);
    if (!key || !(await crypto.subtle.verify("HMAC", key, decode(signature), new TextEncoder().encode(body)))) return null;
    if (!(session.exp > Date.now() / 1000)) return null;
    // Taking someone off the list signs them out.
    if (session.kind === "google" && !approved(session.email)) return null;
    return session;
  } catch {
    return null;
  }
}
