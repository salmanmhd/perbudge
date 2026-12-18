/**
 * Telegram: choose which credit card an entry was paid with. Every saved entry
 * carries a "💳 Card" button when the user has a card; tapping it lists the
 * cards (or flips a single card on and off) and updates the entry.
 */
import mongoose from "mongoose";
import Account from "@/lib/models/account";
import Transaction from "@/lib/models/transaction";
import {
  answerCallbackQuery,
  editTelegramMessageText,
  editTelegramReplyMarkup,
  sendTelegramMessage,
  type InlineKeyboardMarkup,
} from "@/lib/telegram";
import { computeCardUsage, CARD_LIMIT_PCT, CARD_NEAR_PCT } from "@/lib/card-usage";
import { daysUntil, formatINR, nextDueDate } from "@/lib/finance";
import { recordCardPayment } from "@/lib/links";

const CARD_LINE = /\n💳 [^\n]*$/;

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

const cardLabel = (c: { name: string; last4?: string | null }) =>
  c.last4 ? `${c.name} ·${c.last4}` : c.name;

/** Adds "💳 Card" beside Undo, when the user has any credit card. */
export async function withCardButton(
  userId: mongoose.Types.ObjectId,
  keyboard: InlineKeyboardMarkup,
  txId: string
): Promise<InlineKeyboardMarkup> {
  const has = await Account.exists({ userId, type: "credit_card", archived: false });
  if (!has) return keyboard;
  const rows = keyboard.inline_keyboard.map((r) => [...r]);
  const first = rows[0] ?? [];
  // Before Undo, which is always last in the first row.
  first.splice(Math.max(0, first.length - 1), 0, { text: "💳 Card", callback_data: `card:${txId}` });
  rows[0] = first;
  return { inline_keyboard: rows };
}

/**
 * The card a message named: "@cc" or "@card" is the default card, otherwise the
 * card whose last 4 digits match or whose name starts with (or contains) the
 * text. null when there is no such card.
 */
export async function findCardByHint(userId: mongoose.Types.ObjectId, hint: string) {
  const cards = await Account.find({ userId, type: "credit_card", archived: false })
    .sort({ isDefault: -1, createdAt: 1 })
    .lean();
  if (!cards.length) return null;
  if (hint === "cc" || hint === "card") return cards[0];
  const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
  const h = norm(hint);
  return (
    cards.find((c) => c.last4 === hint) ??
    cards.find((c) => norm(c.name).startsWith(h)) ??
    cards.find((c) => norm(c.name).includes(h)) ??
    null
  );
}

export { cardLabel };

/** The buttons an entry shows once it is saved. */
function entryKeyboard(txId: string): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "Category", callback_data: `pick:${txId}` },
        { text: "💳 Card", callback_data: `card:${txId}` },
        { text: "↩️ Undo", callback_data: `del:${txId}` },
      ],
    ],
  };
}

/** cbp:ask|yes|no:<cardId>: record a payment towards a card's bill, with a confirm step. */
async function handleBillCallback(
  user: { _id: mongoose.Types.ObjectId },
  chatId: number,
  messageId: number | undefined,
  callbackQueryId: string,
  data: string
): Promise<boolean> {
  const [, step, cardId] = data.split(":");
  if (!cardId || !mongoose.Types.ObjectId.isValid(cardId)) {
    await answerCallbackQuery(callbackQueryId, "Invalid card.", true);
    return true;
  }
  const card = (await computeCardUsage(user._id)).find((c) => c._id === cardId);
  if (!card) {
    await answerCallbackQuery(callbackQueryId, "That card isn't available.", true);
    return true;
  }
  const show = async (text: string, keyboard: InlineKeyboardMarkup = { inline_keyboard: [] }) => {
    if (messageId) await editTelegramMessageText(chatId, messageId, text, { reply_markup: keyboard });
  };

  if (step === "no") {
    await show("Cancelled. Nothing was recorded.");
    await answerCallbackQuery(callbackQueryId);
    return true;
  }
  if (card.dueNow <= 0) {
    await answerCallbackQuery(callbackQueryId, `Nothing due on ${card.name} this cycle.`, true);
    return true;
  }
  if (step === "ask") {
    await show(`Record ${money(card.dueNow)} paid to ${cardLabel(card)} today?\nIt lowers what the card owes and isn't counted as spending.`, {
      inline_keyboard: [
        [
          { text: "Yes, record it", callback_data: `cbp:yes:${cardId}` },
          { text: "Cancel", callback_data: `cbp:no:${cardId}` },
        ],
      ],
    });
    await answerCallbackQuery(callbackQueryId);
    return true;
  }
  if (step === "yes") {
    const res = await recordCardPayment(user._id, cardId, { amount: card.dueNow });
    if (!res.ok) {
      await answerCallbackQuery(callbackQueryId, res.error, true);
      return true;
    }
    await show(`✅ Recorded ${money(res.amount)} paid to ${cardLabel(card)}.\nUse /card to see the card now.`);
    await answerCallbackQuery(callbackQueryId, "Recorded");
    return true;
  }
  await answerCallbackQuery(callbackQueryId);
  return true;
}

/** Handles card:* and cd:* buttons. Returns true when handled. */
export async function handleCardCallback(
  user: { _id: mongoose.Types.ObjectId },
  chatId: number,
  messageId: number | undefined,
  callbackQueryId: string,
  data: string,
  messageText: string | undefined
): Promise<boolean> {
  if (data.startsWith("cbp:")) return handleBillCallback(user, chatId, messageId, callbackQueryId, data);
  const isList = data.startsWith("card:");
  if (!isList && !data.startsWith("cd:")) return false;

  const [, txId, choice] = data.split(":");
  if (!txId || !mongoose.Types.ObjectId.isValid(txId)) {
    await answerCallbackQuery(callbackQueryId, "Invalid transaction.", true);
    return true;
  }
  const tx = await Transaction.findOne({ _id: txId, userId: user._id });
  if (!tx) {
    await answerCallbackQuery(callbackQueryId, "That entry is gone.", true);
    return true;
  }
  const cards = await Account.find({ userId: user._id, type: "credit_card", archived: false })
    .sort({ isDefault: -1, createdAt: 1 })
    .lean();
  if (!cards.length) {
    await answerCallbackQuery(callbackQueryId, "No credit cards yet. Add one in Perbudge under Accounts.", true);
    return true;
  }

  const apply = async (card: (typeof cards)[number] | null) => {
    if (card) {
      await Transaction.updateOne(
        { _id: tx._id, userId: user._id },
        { $set: { paymentMode: "credit_card", accountId: card._id } }
      );
    } else {
      await Transaction.updateOne(
        { _id: tx._id, userId: user._id },
        { $set: { paymentMode: "cash" }, $unset: { accountId: 1 } }
      );
    }
    const base = (messageText ?? `${inr(tx.amount)} · ${tx.note || "Expense"}`).replace(CARD_LINE, "");
    if (messageId) {
      await editTelegramMessageText(chatId, messageId, card ? `${base}\n💳 ${cardLabel(card)}` : base, {
        reply_markup: entryKeyboard(txId),
      });
    }
    await answerCallbackQuery(callbackQueryId, card ? `💳 ${cardLabel(card)}` : "Cash / UPI");
  };

  if (isList) {
    // One card: a tap flips it on, a second tap back to cash.
    if (cards.length === 1) {
      const onIt = tx.paymentMode === "credit_card" && String(tx.accountId) === String(cards[0]._id);
      await apply(onIt ? null : cards[0]);
      return true;
    }
    if (messageId) {
      await editTelegramReplyMarkup(chatId, messageId, {
        inline_keyboard: [
          ...cards.map((c) => [{ text: `💳 ${cardLabel(c)}`, callback_data: `cd:${txId}:${c._id}` }]),
          [
            { text: "Cash / UPI", callback_data: `cd:${txId}:cash` },
            { text: "Back", callback_data: `cd:${txId}:back` },
          ],
        ],
      });
    }
    await answerCallbackQuery(callbackQueryId);
    return true;
  }

  if (choice === "back") {
    if (messageId) await editTelegramReplyMarkup(chatId, messageId, entryKeyboard(txId));
    await answerCallbackQuery(callbackQueryId);
    return true;
  }
  if (choice === "cash") {
    await apply(null);
    return true;
  }
  const card = cards.find((c) => String(c._id) === choice);
  if (!card) {
    await answerCallbackQuery(callbackQueryId, "That card isn't available any more.", true);
    return true;
  }
  await apply(card);
  return true;
}

const money = (n: number) => formatINR(Math.round(n));
const compact = (n: number) => formatINR(Math.round(n), { compact: true });

/** Handles /card (or /cards): every credit card with its numbers. Returns true when handled. */
export async function handleCardCommand(
  user: { _id: mongoose.Types.ObjectId },
  chatId: number,
  command: string,
  appUrl: string
): Promise<boolean> {
  if (command !== "/card" && command !== "/cards") return false;

  const open: InlineKeyboardMarkup | undefined = appUrl.startsWith("https://")
    ? { inline_keyboard: [[{ text: "Open Accounts & Cards", url: `${appUrl}/dashboard/accounts` }]] }
    : undefined;

  const cards = await computeCardUsage(user._id);
  if (!cards.length) {
    await sendTelegramMessage(chatId, "No credit cards yet. Add one under Accounts & Cards.", { reply_markup: open });
    return true;
  }

  const blocks = cards.map((c) => {
    const pct = c.utilizationPct;
    const flag =
      pct === undefined ? "" : pct >= CARD_LIMIT_PCT ? `  ⚠️ over ${CARD_LIMIT_PCT}%` : pct >= CARD_NEAR_PCT ? `  ⚠️ near ${CARD_LIMIT_PCT}%` : "";
    const lines = [`${cardLabel(c)}${flag}`];
    lines.push(
      c.creditLimit
        ? `${money(c.cycleSpend)} this cycle · ${pct}% of ${compact(c.creditLimit)} used`
        : `${money(c.cycleSpend)} this cycle`
    );
    if (c.paidThisCycle > 0) lines.push(`Paid ${money(c.paidThisCycle)} · ${money(c.dueNow)} to pay`);
    const due = c.dueDay ? daysUntil(nextDueDate(c.dueDay)) : null;
    const tail = [
      c.availableCredit !== undefined ? `Free ${compact(c.availableCredit)}` : null,
      due === null ? null : due < 0 ? `${-due}d overdue` : due === 0 ? "Due today" : `Due in ${due}d`,
    ].filter(Boolean);
    if (tail.length) lines.push(tail.join(" · "));
    if (c.emiCount) lines.push(`EMI ×${c.emiCount} · ${money(c.emiMonthly ?? 0)}/mo · ${money(c.emiOutstanding)} left`);
    return lines.join("\n");
  });

  const spent = cards.reduce((sum, c) => sum + c.cycleSpend, 0);
  const free = cards.reduce((sum, c) => sum + (c.availableCredit ?? 0), 0);
  const total = cards.length > 1 ? `\n\nTotal ${money(spent)} this cycle · ${compact(free)} free` : "";
  // A button per card that owes something, to record paying its bill.
  const payRows = cards
    .filter((c) => c.dueNow > 0)
    .map((c) => [{ text: `💸 Paid ${c.name} bill`.slice(0, 60), callback_data: `cbp:ask:${c._id}` }]);
  const keyboard: InlineKeyboardMarkup = { inline_keyboard: [...payRows, ...(open?.inline_keyboard ?? [])] };
  await sendTelegramMessage(chatId, `💳 Your cards\n\n${blocks.join("\n\n")}${total}`, { reply_markup: keyboard });
  return true;
}
