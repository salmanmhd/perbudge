import type { NextRequest } from "next/server";

/**
 * Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`. These routes message
 * every user and spend AI quota, so in production they stay closed until the
 * secret is set. Local development can call them without one.
 */
export function isCronRequest(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return req.headers.get("authorization") === `Bearer ${secret}`;
}
