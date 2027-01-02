import { writeFile } from "node:fs/promises";
import { SESSION_COOKIE, signSession } from "../lib/auth";
import { AUTH, SIGNED_IN } from "./auth.env";

/** The specs run signed in as an approved account, with a cookie signed as the server would. */
export default async function setup() {
  Object.assign(process.env, AUTH);
  const exp = Date.now() / 1000 + 60 * 60;
  const value = await signSession({ kind: "google", email: AUTH.ALLOWED_EMAILS, exp });
  const cookie = { name: SESSION_COOKIE, value, domain: "localhost", path: "/", expires: Math.floor(exp), httpOnly: true, secure: false, sameSite: "Lax" };
  await writeFile(SIGNED_IN, JSON.stringify({ cookies: [cookie], origins: [] }));
}
