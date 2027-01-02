import { cookies } from "next/headers";
import { readSession, SESSION_COOKIE } from "@/lib/auth";
import HousemateApp from "./HousemateApp";

export default async function Page() {
  const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  return <HousemateApp signedIn={!!session} demoId={session?.kind === "demo" ? session.id : undefined} />;
}
