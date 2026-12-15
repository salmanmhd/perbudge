/**
 * Weekly and monthly reports for Telegram: one image card, plus a short note
 * under it. /report sends the weekly one on demand; the crons send both.
 */
import mongoose from "mongoose";
import type { IUser } from "@/lib/models/user";
import { computeSnapshotForUser, formatSnapshotContext } from "@/lib/actions/finance-snapshot";
import { generateDigestFromContext } from "@/lib/ai/digest";
import { AI_NAME } from "@/lib/ai/persona";
import { computePeriodSummary } from "@/lib/period-summary";
import { renderPeriodImage } from "@/lib/report/image-card";
import { IST_TIMEZONE, istDateKey, istDayStart } from "@/lib/time";
import {
  sendTelegramMessage,
  sendTelegramPhoto,
  withTyping,
  type InlineKeyboardMarkup,
} from "@/lib/telegram";

type ReportUser = Partial<IUser> & { _id: mongoose.Types.ObjectId; firstName?: string };

const day = (d: Date, withYear = false) =>
  d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: IST_TIMEZONE,
  });

function openButton(appUrl: string, path: string, text: string): InlineKeyboardMarkup | undefined {
  // Telegram rejects buttons that don't point to a public https address.
  return appUrl.startsWith("https://") ? { inline_keyboard: [[{ text, url: `${appUrl}${path}` }]] } : undefined;
}

/**
 * The last 7 days as an image, then the AI note. Returns false when there was
 * nothing to report (no spending or income in the week).
 */
export async function sendWeeklyReport(user: ReportUser, chatId: number, appUrl: string): Promise<boolean> {
  const start = istDayStart(-6);
  const summary = await computePeriodSummary(user._id, istDateKey(start), istDateKey());
  if (summary.txCount === 0) return false;

  const png = await renderPeriodImage({
    title: "Weekly report",
    than: "last week",
    rangeLabel: `${day(start)} – ${day(new Date(), true)}`,
    name: user.firstName || "there",
    summary,
  });

  const snapshot = await computeSnapshotForUser(user._id, user);
  const note = await generateDigestFromContext(formatSnapshotContext(snapshot));
  const keyboard = openButton(appUrl, "/dashboard/transactions", "Open this week");

  const photo = await sendTelegramPhoto(chatId, png, { reply_markup: note ? undefined : keyboard });
  if (!photo.ok) throw new Error(photo.description || "Telegram rejected the image");
  if (note) {
    await sendTelegramMessage(chatId, `${AI_NAME}'s weekly note\n\n${note.replace(/\*\*/g, "")}`, {
      reply_markup: keyboard,
    });
  }
  return true;
}

/** A finished month ("YYYY-MM") as an image, then its recap text. */
export async function sendMonthlyReport(
  user: ReportUser,
  chatId: number,
  month: string,
  recap: string | null,
  appUrl: string
): Promise<boolean> {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  const summary = await computePeriodSummary(user._id, `${month}-01`, `${month}-${String(last).padStart(2, "0")}`);
  if (summary.txCount === 0) return false;

  const monthName = new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long" });
  const png = await renderPeriodImage({
    title: `${monthName} report`,
    than: "the month before",
    rangeLabel: `${monthName} ${y}`,
    name: user.firstName || "there",
    summary,
  });

  const keyboard = openButton(appUrl, `/dashboard/transactions?month=${month}`, `Open ${monthName}`);
  const photo = await sendTelegramPhoto(chatId, png, { reply_markup: recap ? undefined : keyboard });
  if (!photo.ok) throw new Error(photo.description || "Telegram rejected the image");
  if (recap) await sendTelegramMessage(chatId, recap.replace(/\*\*/g, ""), { reply_markup: keyboard });
  return true;
}

/** Returns true when the command was handled. */
export async function handleReportCommand(
  user: ReportUser,
  chatId: number,
  command: string,
  appUrl: string
): Promise<boolean> {
  if (command !== "/report") return false;

  await withTyping(chatId, async () => {
    try {
      const sent = await sendWeeklyReport(user, chatId, appUrl);
      if (!sent) {
        await sendTelegramMessage(chatId, "Nothing logged in the last 7 days. Add an expense first, e.g. 250 biryani");
      }
    } catch (error) {
      console.error("Telegram weekly report failed:", error);
      await sendTelegramMessage(chatId, "Couldn't build the report right now. Try again in a minute.");
    }
  });
  return true;
}
