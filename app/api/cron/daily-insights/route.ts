import { NextRequest, NextResponse } from "next/server";
import connectToDatabase from "@/lib/db";
import User from "@/lib/models/user";
import { sendTelegramMessage, sendTelegramRichMessage } from "@/lib/telegram";
import { buildDailyReport } from "@/lib/daily-report";
import { errorMessage } from "@/lib/errors";
import { isCronRequest } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily insights cron (15:30 UTC = 9 PM IST). Vercel Cron calls this with
 * `Authorization: Bearer ${CRON_SECRET}`. It messages every Telegram-linked user
 * who hasn't muted it, but only when something was spent or needs a warning.
 */
export async function GET(req: NextRequest) {
  if (!isCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectToDatabase();
  const users = await User.find({
    telegramChatId: { $exists: true, $ne: null },
    telegramDailyInsights: { $ne: false },
  })
    .select("_id telegramChatId")
    .lean();

  let sent = 0;
  let skipped = 0;
  const failures: string[] = [];

  for (const u of users) {
    try {
      const report = await buildDailyReport(u._id);
      if (!report) {
        skipped++;
        continue;
      }
      // Rich message first; plain text if Telegram refuses it.
      const rich = await sendTelegramRichMessage(u.telegramChatId!, report.html).catch(() => null);
      if (!rich?.ok) await sendTelegramMessage(u.telegramChatId!, report.text);
      sent++;
    } catch (e) {
      failures.push(`${u._id}: ${errorMessage(e, "failed")}`);
    }
  }

  return NextResponse.json({ ok: true, users: users.length, sent, skipped, failures });
}
