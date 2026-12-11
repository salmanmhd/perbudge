/**
 * Telegram access to the rest of Perbudge: loans/EMIs, money owed, budget,
 * and Ask AI. Plain-text messages (no parse_mode) so user-entered names never
 * break Markdown.
 */
import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import Loan from "@/lib/models/loan";
import Ledger from "@/lib/models/ledger";
import Transaction from "@/lib/models/transaction";
import type { IUser } from "@/lib/models/user";
import {
  daysUntil,
  formatINR,
  ledgerOutstanding,
  loanOutstanding,
  loanRemainingEmis,
  nextDueDate,
  round2,
} from "@/lib/finance";
import { computeSnapshotForUser, formatSnapshotContext } from "@/lib/actions/finance-snapshot";
import { generateWithModelFallback } from "@/lib/ai-audit";
import {
  answerCallbackQuery,
  editTelegramMessageText,
  sendTelegramMessage,
  withTyping,
  type InlineKeyboardMarkup,
} from "@/lib/telegram";

type TgUser = Pick<IUser, "firstName" | "monthlyIncome" | "savingsTargetPct" | "categoryBudgets" | "financialGoals"> & {
  _id: mongoose.Types.ObjectId;
};

const inr = (n: number) => formatINR(n);

function dueLabel(dueDay: number): string {
  const d = daysUntil(nextDueDate(dueDay));
  if (d === 0) return "due today";
  if (d === 1) return "due tomorrow";
  return `due in ${d}d`;
}

/* ── Loans / EMIs ─────────────────────────────────────────────── */

async function loansView(userId: mongoose.Types.ObjectId): Promise<{
  text: string;
  keyboard: InlineKeyboardMarkup;
}> {
  const loans = await Loan.find({ userId, status: "active" }).lean();
  if (loans.length === 0) {
    return {
      text: "🏦 No active loans or EMIs. Add them on the Loans page of the dashboard.",
      keyboard: { inline_keyboard: [] },
    };
  }
  loans.sort((a, b) => daysUntil(nextDueDate(a.dueDay)) - daysUntil(nextDueDate(b.dueDay)));

  const monthly = loans.reduce((s, l) => s + l.emiAmount, 0);
  const outstanding = loans.reduce((s, l) => s + loanOutstanding(l), 0);
  const lines = [`🏦 EMIs: ${inr(monthly)}/month · ${inr(outstanding)} outstanding`, ""];
  const rows: InlineKeyboardMarkup["inline_keyboard"] = [];
  for (const l of loans) {
    lines.push(
      `• ${l.name}: ${inr(l.emiAmount)}, ${dueLabel(l.dueDay)} · ${l.emisPaid}/${l.tenureMonths} paid`
    );
    rows.push([{ text: `✅ Paid ${l.name}`.slice(0, 60), callback_data: `emi:${String(l._id)}` }]);
  }
  lines.push("", "Tap a button after an EMI is debited.");
  return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
}

/* ── Money owed ───────────────────────────────────────────────── */

async function owedView(userId: mongoose.Types.ObjectId): Promise<{
  text: string;
  keyboard: InlineKeyboardMarkup;
}> {
  const rows = await Ledger.find({ userId, status: "open" }).sort({ date: -1 }).lean();
  if (rows.length === 0) {
    return {
      text:
        "🤝 Nothing owed either way.\n\nLog one with:\n/lent 500 Rahul — they owe you\n/borrowed 500 Rahul — you owe them",
      keyboard: { inline_keyboard: [] },
    };
  }
  let receivable = 0;
  let payable = 0;
  for (const e of rows) {
    if (e.direction === "receivable") receivable += ledgerOutstanding(e);
    else payable += ledgerOutstanding(e);
  }
  const lines = [`🤝 Owed to you ${inr(receivable)} · You owe ${inr(payable)}`, ""];
  const kb: InlineKeyboardMarkup["inline_keyboard"] = [];
  for (const e of rows.slice(0, 10)) {
    const out = ledgerOutstanding(e);
    const who = e.counterpartyName;
    lines.push(
      e.direction === "receivable"
        ? `• ${who} owes you ${inr(out)}${e.description ? ` (${e.description})` : ""}`
        : `• You owe ${who} ${inr(out)}${e.description ? ` (${e.description})` : ""}`
    );
    kb.push([{ text: `✅ Settle ${who} ${inr(out)}`.slice(0, 60), callback_data: `led:${String(e._id)}` }]);
  }
  if (rows.length > 10) lines.push(`…and ${rows.length - 10} more on the dashboard`);
  return { text: lines.join("\n"), keyboard: { inline_keyboard: kb } };
}

/* ── Budget ───────────────────────────────────────────────────── */

async function budgetText(user: TgUser): Promise<string> {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate() + 1;

  const [spendAgg, emiAgg] = await Promise.all([
    Transaction.aggregate([
      { $match: { userId: user._id, type: "expense", date: { $gte: startOfMonth } } },
      { $group: { _id: { $toLower: "$category" }, total: { $sum: "$amount" } } },
    ]),
    Loan.aggregate([
      { $match: { userId: user._id, status: "active" } },
      { $group: { _id: null, total: { $sum: "$emiAmount" } } },
    ]),
  ]);
  const spendBy: Record<string, number> = {};
  for (const r of spendAgg) spendBy[String(r._id)] = r.total;
  const spent = Object.values(spendBy).reduce((a, b) => a + b, 0);
  const emis = emiAgg[0]?.total ?? 0;
  const income = user.monthlyIncome || 0;

  const lines = [`💰 Budget — ${now.toLocaleString("en-IN", { month: "long" })}`, ""];
  if (income > 0) {
    const savingsPct = user.savingsTargetPct ?? 20;
    const savings = round2((income * savingsPct) / 100);
    const free = Math.max(0, income - emis - savings);
    const left = round2(free - spent);
    lines.push(
      `Income ${inr(income)} − EMIs ${inr(emis)} − savings ${inr(savings)} = ${inr(free)} to spend`,
      `Spent so far: ${inr(spent)}`,
      left >= 0
        ? `✅ Safe to spend: ${inr(left)} (~${inr(Math.floor(left / daysLeft))}/day for ${daysLeft} days)`
        : `🚨 Over by ${inr(-left)}. Savings target is at risk.`
    );
  } else {
    lines.push(`Spent so far: ${inr(spent)}`, "Set your monthly income on the Budget page to see safe-to-spend.");
  }

  const budgets = (user.categoryBudgets ?? []).filter((b) => b.limit > 0);
  if (budgets.length) {
    lines.push("", "Category limits:");
    for (const b of budgets) {
      const s = spendBy[b.category.toLowerCase()] || 0;
      const pct = Math.round((s / b.limit) * 100);
      const icon = pct >= 100 ? "🚨" : pct >= 80 ? "⚠️" : "•";
      lines.push(`${icon} ${b.category}: ${inr(s)} / ${inr(b.limit)} (${pct}%)`);
    }
  }
  return lines.join("\n");
}

/* ── Ask AI ───────────────────────────────────────────────────── */

async function askAi(user: TgUser, question: string): Promise<string> {
  const snapshot = await computeSnapshotForUser(user._id, user);
  const res = await generateWithModelFallback(question, {
    systemInstruction:
      "You are Perbudge's personal finance co-pilot, replying inside Telegram. " +
      "Answer using the user's data below. Be concrete with ₹ numbers, at most ~120 words, " +
      "plain text only (no Markdown, no tables). You are not a licensed advisor; don't recommend specific investment products.\n\n" +
      formatSnapshotContext(snapshot),
    temperature: 0.4,
  });
  return res.text || "🤖 AI is unavailable right now. Try again in a bit.";
}

/* ── Command + callback entry points ──────────────────────────── */

export const FEATURE_HELP =
  "• /emi — Loans & EMIs, mark one paid\n" +
  "• /owed — Who owes whom, settle up\n" +
  "• /lent 500 Rahul — They owe you\n" +
  "• /borrowed 500 Rahul — You owe them\n" +
  "• /budget — Safe-to-spend & category limits\n" +
  "• /ask <question> — Ask AI about your money";

/** Returns true when the command was handled. */
export async function handleFeatureCommand(
  user: TgUser,
  chatId: number,
  command: string,
  text: string
): Promise<boolean> {
  const rest = text.replace(/^\S+\s*/, "").trim();

  if (command === "/emi" || command === "/loans") {
    const v = await loansView(user._id);
    await sendTelegramMessage(chatId, v.text, { reply_markup: v.keyboard });
    return true;
  }

  if (command === "/owed") {
    const v = await owedView(user._id);
    await sendTelegramMessage(chatId, v.text, { reply_markup: v.keyboard });
    return true;
  }

  if (command === "/lent" || command === "/borrowed") {
    const m = rest.match(/^₹?\s*(\d+(?:\.\d{1,2})?)\s+(.+)$/);
    if (!m) {
      await sendTelegramMessage(chatId, `Format: ${command} <amount> <name> [note]\nExample: ${command} 500 Rahul dinner`);
      return true;
    }
    const amount = round2(Number(m[1]));
    const [name, ...noteParts] = m[2].trim().split(/\s+/);
    const receivable = command === "/lent";
    await Ledger.create({
      userId: user._id,
      kind: "personal",
      direction: receivable ? "receivable" : "payable",
      counterpartyName: name,
      amount,
      settledAmount: 0,
      description: noteParts.join(" ") || undefined,
      date: new Date(),
      status: "open",
    });
    revalidatePath("/dashboard/owed");
    revalidatePath("/dashboard");
    await sendTelegramMessage(
      chatId,
      receivable ? `🤝 Noted: ${name} owes you ${inr(amount)}.` : `🤝 Noted: you owe ${name} ${inr(amount)}.`,
      { reply_markup: { inline_keyboard: [[{ text: "📋 All dues", callback_data: "owedlist" }]] } }
    );
    return true;
  }

  if (command === "/budget") {
    await sendTelegramMessage(chatId, await budgetText(user));
    return true;
  }

  if (command === "/ask") {
    if (!rest) {
      await sendTelegramMessage(chatId, "Ask anything, e.g.\n/ask can I afford a ₹30k phone this month?");
      return true;
    }
    const answer = await withTyping(chatId, () => askAi(user, rest));
    await sendTelegramMessage(chatId, answer);
    return true;
  }

  return false;
}

/** Handles emi:/led:/owedlist callbacks. Returns true when handled. */
export async function handleFeatureCallback(
  user: TgUser,
  chatId: number,
  messageId: number | undefined,
  callbackQueryId: string,
  data: string
): Promise<boolean> {
  if (data === "owedlist") {
    const v = await owedView(user._id);
    await sendTelegramMessage(chatId, v.text, { reply_markup: v.keyboard });
    await answerCallbackQuery(callbackQueryId);
    return true;
  }

  const [action, id] = data.split(":");
  if (action !== "emi" && action !== "led") return false;
  if (!id || !mongoose.Types.ObjectId.isValid(id)) {
    await answerCallbackQuery(callbackQueryId, "Invalid item.", true);
    return true;
  }

  if (action === "emi") {
    const loan = await Loan.findOne({ _id: id, userId: user._id });
    if (!loan || loan.emisPaid >= loan.tenureMonths) {
      await answerCallbackQuery(callbackQueryId, "Loan not found or already fully paid.", true);
      return true;
    }
    loan.emisPaid += 1;
    if (loan.emisPaid >= loan.tenureMonths) loan.status = "closed";
    await loan.save();
    revalidatePath("/dashboard/loans");
    revalidatePath("/dashboard");

    const left = loanRemainingEmis(loan);
    await answerCallbackQuery(
      callbackQueryId,
      left === 0 ? `🎉 ${loan.name} is fully paid off!` : `${loan.name}: ${left} EMIs left`,
      left === 0
    );
    const v = await loansView(user._id);
    if (messageId) await editTelegramMessageText(chatId, messageId, v.text, { reply_markup: v.keyboard });
    return true;
  }

  const entry = await Ledger.findOne({ _id: id, userId: user._id });
  if (!entry || entry.status === "settled") {
    await answerCallbackQuery(callbackQueryId, "Already settled.", true);
    return true;
  }
  entry.settledAmount = entry.amount;
  entry.status = "settled";
  await entry.save();
  revalidatePath("/dashboard/owed");
  revalidatePath("/dashboard");
  await answerCallbackQuery(callbackQueryId, `Settled with ${entry.counterpartyName}`);
  const v = await owedView(user._id);
  if (messageId) await editTelegramMessageText(chatId, messageId, v.text, { reply_markup: v.keyboard });
  return true;
}

/** EMIs due tomorrow, for the daily 9 PM cron. Null when none. */
export async function emiReminderText(userId: mongoose.Types.ObjectId): Promise<string | null> {
  const loans = await Loan.find({ userId, status: "active" }).lean();
  const due = loans.filter((l) => daysUntil(nextDueDate(l.dueDay)) === 1);
  if (due.length === 0) return null;
  const lines = due.map((l) => `• ${l.name}: ${inr(l.emiAmount)}`);
  return `⏰ EMI due tomorrow — keep the balance ready:\n${lines.join("\n")}\n\nSend /emi to mark it paid.`;
}
