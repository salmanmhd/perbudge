/**
 * Telegram /bills: what is coming up (bills, EMIs, card bills, dues) with a
 * Paid button per recurring bill.
 */
import type mongoose from "mongoose";
import { answerCallbackQuery, editTelegramMessageText, sendTelegramMessage, type InlineKeyboardMarkup } from "@/lib/telegram";
import { markBillPaid, upcoming } from "@/lib/bills";
import { formatINR } from "@/lib/finance";

const money = (n: number) => formatINR(Math.round(n));

export const when = (days: number) => (days < 0 ? `${-days}d late` : days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days}d`);

async function view(userId: mongoose.Types.ObjectId, appUrl: string) {
  const items = await upcoming(userId, 14);
  if (!items.length) return { text: "Nothing due in the next 2 weeks.", keyboard: undefined as InlineKeyboardMarkup | undefined };

  const lines = items.map((i) => `• ${i.name} · ${i.direction === "receivable" ? "+" : ""}${money(i.amount)} · ${when(i.days)}`);
  const rows: InlineKeyboardMarkup["inline_keyboard"] = items
    .filter((i) => i.kind === "bill")
    .slice(0, 8)
    .map((i) => [{ text: `✓ Paid ${i.name}`.slice(0, 60), callback_data: `bl:${i.id}` }]);
  if (appUrl.startsWith("https://")) rows.push([{ text: "Open Bills", url: `${appUrl}/dashboard/bills` }]);
  return { text: `🧾 Coming up\n\n${lines.join("\n")}`, keyboard: rows.length ? { inline_keyboard: rows } : undefined };
}

/** Handles /bills. Returns true when handled. */
export async function handleBillsCommand(user: { _id: mongoose.Types.ObjectId }, chatId: number, command: string, appUrl: string): Promise<boolean> {
  if (command !== "/bills" && command !== "/due") return false;
  const v = await view(user._id, appUrl);
  await sendTelegramMessage(chatId, v.text, { reply_markup: v.keyboard });
  return true;
}

/** Handles the bl:<id> Paid buttons. Returns true when handled. */
export async function handleBillsCallback(
  user: { _id: mongoose.Types.ObjectId },
  chatId: number,
  messageId: number | undefined,
  callbackQueryId: string,
  data: string,
  appUrl: string
): Promise<boolean> {
  if (!data.startsWith("bl:")) return false;
  const res = await markBillPaid(user._id, data.slice(3));
  if (!res.ok) {
    await answerCallbackQuery(callbackQueryId, res.error, true);
    return true;
  }
  await answerCallbackQuery(callbackQueryId, `Saved ${money(res.amount)}`);
  const v = await view(user._id, appUrl);
  if (messageId) await editTelegramMessageText(chatId, messageId, v.text, { reply_markup: v.keyboard ?? { inline_keyboard: [] } });
  return true;
}
