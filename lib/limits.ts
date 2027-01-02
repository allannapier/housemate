/**
 * Daily caps on Gemini use, counted in D1 so every Cloudflare location sees the same number.
 * A day is a UTC day. Each cap can be changed in wrangler.jsonc:
 *
 * DEMO_DAILY_LIMIT        one demo
 * ALL_DEMOS_DAILY_LIMIT   all demos together, as every tap on Demo starts a new one
 * HOME_DAILY_LIMIT        one signed-in home
 *
 * Making a picture costs far more than anything else, so cleaning has caps of its own:
 * DEMO_DAILY_CLEANS, ALL_DEMOS_DAILY_CLEANS and HOME_DAILY_CLEANS.
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import { openForDevelopment, readSession, SESSION_COOKIE, type Session } from "./auth";

/** The parts of a D1 binding used here. */
interface Statement {
  bind(...values: unknown[]): Statement;
}
export interface Database {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<{ results: unknown[] }[]>;
}

declare global {
  interface CloudflareEnv {
    /** Set up in wrangler.jsonc. */
    DB?: Database;
  }
}

const TABLE = `CREATE TABLE IF NOT EXISTS gemini_usage (
  day TEXT NOT NULL, scope TEXT NOT NULL, used INTEGER NOT NULL, PRIMARY KEY (day, scope))`;

/** Adds one unless the cap is reached, in one statement so that requests at once can't slip past. */
const COUNT = `INSERT INTO gemini_usage (day, scope, used) SELECT ?1, ?2, 1 WHERE ?3 > 0
  ON CONFLICT (day, scope) DO UPDATE SET used = used + 1 WHERE used < ?3
  RETURNING used`;

function cap(name: string, fallback: number): number {
  const set = process.env[name]?.trim();
  return set && Number(set) >= 0 ? Number(set) : fallback;
}

/** "clean" makes a picture; everything else is "gemini". */
export type Use = "gemini" | "clean";

/** What one request counts against, narrowest first. */
function caps(session: Session, use: Use) {
  const clean = use === "clean";
  const of = clean ? "clean:" : "";
  const what = clean ? "photo cleaning " : "";
  const [home, demo, demos] = clean
    ? [cap("HOME_DAILY_CLEANS", 100), cap("DEMO_DAILY_CLEANS", 15), cap("ALL_DEMOS_DAILY_CLEANS", 150)]
    : [cap("HOME_DAILY_LIMIT", 200), cap("DEMO_DAILY_LIMIT", 30), cap("ALL_DEMOS_DAILY_LIMIT", 300)];

  if (session.kind === "google") {
    return [
      {
        scope: `${of}home:${session.email.toLowerCase()}`,
        max: home,
        message: `You’ve reached today’s ${what}limit. Try again tomorrow.`,
      },
    ];
  }
  return [
    { scope: `${of}demo:${session.id}`, max: demo, message: `This demo has reached today’s ${what}limit.` },
    { scope: `${of}demos`, max: demos, message: `The demo has reached today’s ${what}limit. Try again tomorrow.` },
  ];
}

const refuse = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * Count one Gemini request for whoever is asking, before it is made.
 * Returns the refusal to send back, or null to go ahead.
 */
export async function overLimit(req: NextRequest, use: Use = "gemini"): Promise<NextResponse | null> {
  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return openForDevelopment() ? null : refuse("Reload the page and sign in.", 401);

  let db: Database | undefined;
  try {
    db = getCloudflareContext().env.DB;
  } catch {
    return null; // not running on Cloudflare, so there is nowhere to count
  }

  try {
    if (!db) throw new Error("No DB binding");
    const day = new Date().toISOString().slice(0, 10);
    for (const { scope, max, message } of caps(session, use)) {
      const [, counted] = await db.batch([db.prepare(TABLE), db.prepare(COUNT).bind(day, scope, max)]);
      if (!counted.results.length) return refuse(message, 429);
    }
    return null;
  } catch (err) {
    console.error("couldn’t count Gemini use", err);
    // Strangers don't get uncounted use of the key; the owner isn't locked out of their own home.
    return session.kind === "demo" ? refuse("The demo can’t use Gemini just now. Try again later.", 503) : null;
  }
}
