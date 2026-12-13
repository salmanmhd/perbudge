/**
 * Telegram /report: the weekly report in three formats (image card, rich
 * message, HTML file) so they can be compared on a real phone. All three use
 * the same snapshot and one AI note.
 */
import mongoose from "mongoose";
import type { IUser } from "@/lib/models/user";
import { computeSnapshotForUser, formatSnapshotContext } from "@/lib/actions/finance-snapshot";
import { generateDigestFromContext } from "@/lib/ai/digest";
import { AI_NAME } from "@/lib/ai/persona";
import { renderWeeklyReportEmail } from "@/lib/email/weekly-report";
import { renderReportImage } from "@/lib/report/image-card";
import { renderReportRichHtml } from "@/lib/report/rich";
import { IST_TIMEZONE } from "@/lib/time";
import {
  sendTelegramDocument,
  sendTelegramMessage,
  sendTelegramPhoto,
  sendTelegramRichMessage,
  withTyping,
  type InlineKeyboardMarkup,
  type TelegramResult,
} from "@/lib/telegram";

type ReportUser = Partial<IUser> & { _id: mongoose.Types.ObjectId; firstName?: string };

/** Returns true when the command was handled. */
export async function handleReportCommand(
  user: ReportUser,
  chatId: number,
  command: string,
  appUrl: string
): Promise<boolean> {
  if (command !== "/report") return false;

  await withTyping(chatId, async () => {
    const snapshot = await computeSnapshotForUser(user._id, user);
    if (snapshot.recentCount === 0) {
      await sendTelegramMessage(chatId, "There's nothing to report yet. Log an expense first, e.g. 250 biryani");
      return;
    }

    const note = await generateDigestFromContext(formatSnapshotContext(snapshot));
    const dateLabel = new Date().toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: IST_TIMEZONE,
    });
    // Telegram rejects buttons that don't point to a public https address.
    const keyboard: InlineKeyboardMarkup | undefined = appUrl.startsWith("https://")
      ? { inline_keyboard: [[{ text: "Open insights", url: `${appUrl}/dashboard/insights` }]] }
      : undefined;

    // Each format is sent on its own, so one failing doesn't hide the others.
    const attempt = async (name: string, send: () => Promise<TelegramResult>) => {
      try {
        const res = await send();
        if (!res.ok) throw new Error(res.description || "Telegram rejected it");
      } catch (error) {
        console.error(`Telegram report (${name}) failed:`, error);
        const reason = error instanceof Error ? error.message : "unknown error";
        await sendTelegramMessage(chatId, `${name} couldn't be sent: ${reason}`);
      }
    };

    await attempt("Image card", async () =>
      sendTelegramPhoto(chatId, await renderReportImage(snapshot, dateLabel), {
        caption: "Format 1 of 3: image card",
        reply_markup: note ? undefined : keyboard,
      })
    );
    if (note) {
      await attempt("Image card note", () =>
        sendTelegramMessage(chatId, `${AI_NAME}'s weekly note\n\n${note.replace(/\*\*/g, "")}`, {
          reply_markup: keyboard,
        })
      );
    }

    await attempt("Rich message", () =>
      sendTelegramRichMessage(
        chatId,
        `${renderReportRichHtml(snapshot, note, dateLabel)}<footer>Format 2 of 3: rich message</footer>`,
        { reply_markup: keyboard }
      )
    );

    await attempt("HTML file", () => {
      const { html } = renderWeeklyReportEmail(snapshot, note, appUrl);
      return sendTelegramDocument(chatId, html, "perbudge-weekly-report.html", "text/html", {
        caption: "Format 3 of 3: HTML file. Tap to open it.",
      });
    });
  });
  return true;
}
