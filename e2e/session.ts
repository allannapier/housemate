import { SESSION_COOKIE, signSession } from "../lib/auth";
import { AUTH } from "./auth.env";

/** A browser signed in as `email`, with a cookie signed as the server would. */
export async function signedInState(email: string) {
  Object.assign(process.env, AUTH);
  const exp = Date.now() / 1000 + 60 * 60;
  const value = await signSession({ kind: "google", email, exp });
  const cookie = { name: SESSION_COOKIE, value, domain: "localhost", path: "/", expires: Math.floor(exp), httpOnly: true, secure: false, sameSite: "Lax" as const };
  return { cookies: [cookie], origins: [] };
}
