import { writeFile } from "node:fs/promises";
import { AUTH, EMAIL, SIGNED_IN } from "./auth.env";
import { signedInState } from "./session";

/** The specs run signed in as an approved account. */
export default async function setup() {
  Object.assign(process.env, AUTH);
  await writeFile(SIGNED_IN, JSON.stringify(await signedInState(EMAIL)));
}
