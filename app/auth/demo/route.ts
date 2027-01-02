import { NextRequest } from "next/server";
import { demoKeyMatches, SESSION_SECONDS } from "@/lib/auth";
import { signedIn, toSignIn } from "@/lib/authRoutes";

/** Start a demo. Every call makes a new one, which starts with an empty home. */
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  if (!demoKeyMatches(form?.get("key"))) return toSignIn();
  return signedIn(req, { kind: "demo", id: crypto.randomUUID(), exp: Date.now() / 1000 + SESSION_SECONDS.demo });
}
