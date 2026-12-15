import { NextRequest, NextResponse } from "next/server";
import connectToDatabase from "@/lib/db";
import User from "@/lib/models/user";
import { ensureMonthlySummary, previousMonthKey } from "@/lib/monthly-ai-summary";
import { sendMonthlyReport } from "@/lib/telegram-report";
import { errorMessage } from "@/lib/errors";
import { isCronRequest } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * 1st of every month: write each user's AI recap of the month just ended,
 * store it for the Summary page, and send it to their Telegram if linked.
 * Safe to re-run: months that already have a recap are skipped.
 */
export async function GET(req: NextRequest) {
  if (!isCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectToDatabase();
  const month = req.nextUrl.searchParams.get("month") || previousMonthKey();
  const users = await User.find({}).select("_id firstName telegramChatId monthlyIncome").lean();

  let created = 0;
  let skipped = 0;
  const failures: string[] = [];

  for (const u of users) {
    try {
      const res = await ensureMonthlySummary(u._id, month, u.firstName);
      if (!res || !res.created) {
        skipped++;
        continue;
      }
      created++;
      if (u.telegramChatId) {
        const appUrl = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
        await sendMonthlyReport(u, u.telegramChatId, month, res.text, appUrl).catch(() => {});
      }
    } catch (e) {
      failures.push(`${u._id}: ${errorMessage(e, "failed")}`);
    }
  }

  return NextResponse.json({ ok: true, month, users: users.length, created, skipped, failures });
}
