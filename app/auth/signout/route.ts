import { NextRequest } from "next/server";
import { readSession, SESSION_COOKIE } from "@/lib/auth";
import { toSignIn } from "@/lib/authRoutes";

/** Sign out, or leave the demo and go back to the screen the demo link shows. */
export async function POST(req: NextRequest) {
  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  const res = toSignIn(session?.kind === "demo" ? process.env.DEMO_KEY : null);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
