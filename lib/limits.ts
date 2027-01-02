/**
 * Daily caps on Gemini use, counted in D1 so every Cloudflare location sees the same number.
 * A day is a UTC day. Each cap can be changed in wrangler.jsonc:
 *
 * VISITOR_DAILY_LIMIT        one visitor, when there is no sign-in
 * ALL_VISITORS_DAILY_LIMIT   all visitors together
 * DEMO_DAILY_LIMIT           one demo
 * ALL_DEMOS_DAILY_LIMIT      all demos together, as every tap on Demo starts a new one
 * HOME_DAILY_LIMIT           one signed-in home
 *
 * Making a picture costs far more than anything else, so pictures have caps of their own (the
 * names still say cleans, which is what the first pictures were):
 * VISITOR_DAILY_CLEANS, ALL_VISITORS_DAILY_CLEANS, DEMO_DAILY_CLEANS,
 * ALL_DEMOS_DAILY_CLEANS and HOME_DAILY_CLEANS.
 *
 * Shop searches are paid for past a free monthly allowance, so they have theirs too:
 * the same five names ending in _SEARCHES.
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import { openToAll, readSession, SESSION_COOKIE, type Session } from "./auth";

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

/** "clean" makes a picture and "shop" searches the shops; everything else is "gemini". */
export type Use = "gemini" | "clean" | "shop";

/** Each use's counts: how they are filed and called, and the setting names and caps. */
const USES = {
  gemini: { of: "", what: "", ends: "LIMIT", one: 60, all: 300, home: 200, demo: 30, demos: 300 },
  clean: { of: "clean:", what: "picture ", ends: "CLEANS", one: 30, all: 150, home: 100, demo: 15, demos: 150 },
  shop: { of: "shop:", what: "shop search ", ends: "SEARCHES", one: 20, all: 100, home: 100, demo: 15, demos: 100 },
};

/** Someone using the open site, known only by a scramble of their address. */
interface Visitor {
  kind: "visitor";
  id: string;
}

/** The same for an address all day, different the next, so the address is never stored. */
async function visitor(req: NextRequest, day: string): Promise<Visitor> {
  const address = req.headers.get("cf-connecting-ip") ?? "unknown";
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${day} ${address}`));
  return { kind: "visitor", id: Array.from(new Uint8Array(hash, 0, 12), (b) => b.toString(16).padStart(2, "0")).join("") };
}

/** What one request counts against, narrowest first. */
function caps(who: Session | Visitor, use: Use) {
  const { of, what, ends, ...most } = USES[use];
  if (who.kind === "visitor") {
    const one = cap(`VISITOR_DAILY_${ends}`, most.one);
    const all = cap(`ALL_VISITORS_DAILY_${ends}`, most.all);
    return [
      { scope: `${of}visitor:${who.id}`, max: one, message: `You’ve reached today’s ${what}limit. Try again tomorrow.` },
      { scope: `${of}visitors`, max: all, message: `Showhome has reached today’s ${what}limit. Try again tomorrow.` },
    ];
  }
  if (who.kind === "google") {
    const home = cap(`HOME_DAILY_${ends}`, most.home);
    return [
      {
        scope: `${of}home:${who.email.toLowerCase()}`,
        max: home,
        message: `You’ve reached today’s ${what}limit. Try again tomorrow.`,
      },
    ];
  }
  const demo = cap(`DEMO_DAILY_${ends}`, most.demo);
  const demos = cap(`ALL_DEMOS_DAILY_${ends}`, most.demos);
  return [
    { scope: `${of}demo:${who.id}`, max: demo, message: `This demo has reached today’s ${what}limit.` },
    { scope: `${of}demos`, max: demos, message: `The demo has reached today’s ${what}limit. Try again tomorrow.` },
  ];
}

const refuse = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * Count one request for whoever is asking, before it is made.
 * Returns the refusal to send back, or null to go ahead.
 */
export async function overLimit(req: NextRequest, use: Use = "gemini"): Promise<NextResponse | null> {
  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session && !openToAll()) return refuse("Reload the page and sign in.", 401);

  let db: Database | undefined;
  try {
    db = getCloudflareContext().env.DB;
  } catch {
    return null; // not running on Cloudflare, so there is nowhere to count
  }

  try {
    if (!db) throw new Error("No DB binding");
    const day = new Date().toISOString().slice(0, 10);
    for (const { scope, max, message } of caps(session ?? (await visitor(req, day)), use)) {
      const [, counted] = await db.batch([db.prepare(TABLE), db.prepare(COUNT).bind(day, scope, max)]);
      if (!counted.results.length) return refuse(message, 429);
    }
    return null;
  } catch (err) {
    console.error("couldn’t count Gemini use", err);
    // Strangers don't get uncounted use of the key; the owner isn't locked out of their own home.
    const down = use === "shop" ? "Shop search isn’t available just now." : "Gemini can’t be used just now.";
    return session?.kind === "google" ? null : refuse(`${down} Try again later.`, 503);
  }
}
