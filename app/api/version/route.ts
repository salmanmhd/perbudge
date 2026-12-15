import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Which deploy is live. The installed app compares this with its own. */
export async function GET() {
  return NextResponse.json(
    { build: process.env.VERCEL_GIT_COMMIT_SHA ?? "dev" },
    { headers: { "Cache-Control": "no-store" } }
  );
}
