import type { NextRequest } from "next/server";

/** Browsers send Origin on every POST, so this keeps other sites' pages from using our key. */
export function fromOwnPage(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin || !URL.canParse(origin)) return false;
  return new URL(origin).host === (req.headers.get("host") ?? req.nextUrl.host);
}
