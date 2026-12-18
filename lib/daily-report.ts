/**
 * The 9 PM Telegram message, kept short: what you spent today, where the month
 * stands, and only the warnings that need action. Habits and trivia ("Milk x5")
 * stay on the Insights page, not in a nightly message.
 */
import type mongoose from "mongoose";
import connectToDatabase from "@/lib/db";
import Transaction from "@/lib/models/transaction";
import { displayTitle } from "@/lib/display-title";
import { formatINR } from "@/lib/finance";
import { computeSpendingInsights, type SpendingInsight } from "@/lib/spending-insights";
import { emiReminderText } from "@/lib/telegram-features";
import { billReminders } from "@/lib/bills";
import { when } from "@/lib/telegram-bills";
import { IST_TIMEZONE, istDayStart, istMonthStart, istParts, istMidnight } from "@/lib/time";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Only things you can still act on tonight. */
const WARNING_KINDS = new Set<SpendingInsight["kind"]>(["card_limit", "budget_forecast", "pace", "category_up"]);

export interface DailyReport {
  /** Rich message (headings, table). */
  html: string;
  /** Same content as plain text, used if the rich message is refused. */
  text: string;
}

export async function buildDailyReport(userId: mongoose.Types.ObjectId): Promise<DailyReport | null> {
  await connectToDatabase();
  const now = new Date();
  const todayStart = istDayStart(0, now);
  const monthStart = istMonthStart(0, now);
  const lastStart = istMonthStart(-1, now);
  const { year, month, day } = istParts(now);
  const daysInLast = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // The same point last month, so the comparison is like for like.
  const lastSamePoint = istMidnight(year, month - 1, Math.min(day, daysInLast) + 1);

  const [rows, insights, emi, dueBills] = await Promise.all([
    Transaction.find({ userId, type: "expense", date: { $gte: lastStart, $lte: now } })
      .select("amount date note counterparty category")
      .lean(),
    computeSpendingInsights(userId, now),
    emiReminderText(userId),
    billReminders(userId),
  ]);

  let today = 0;
  let monthTotal = 0;
  let lastToDate = 0;
  const todays: { title: string; amount: number }[] = [];
  for (const r of rows) {
    const d = new Date(r.date);
    if (d >= monthStart) {
      monthTotal += r.amount;
      if (d >= todayStart) {
        today += r.amount;
        todays.push({ title: displayTitle(r.note, r.counterparty) || r.category, amount: r.amount });
      }
    } else if (d < lastSamePoint) {
      lastToDate += r.amount;
    }
  }

  const warnings = insights
    .filter((i) => WARNING_KINDS.has(i.kind) && (i.tone === "urgent" || i.tone === "watch"))
    .slice(0, 2);
  const emiLine = emi
    ? emi.split("\n").filter((l) => l.startsWith("• ")).map((l) => l.slice(2)).join(", ")
    : null;

  // Nothing spent, nothing to warn about: stay quiet rather than nag.
  if (todays.length === 0 && warnings.length === 0 && !emi && dueBills.length === 0) return null;

  const dateLabel = now.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: IST_TIMEZONE,
  });
  const biggest = [...todays].sort((a, b) => b.amount - a.amount).slice(0, 3);
  const vs =
    lastToDate > 0 && monthTotal > 0
      ? `${Math.abs(Math.round(((monthTotal - lastToDate) / lastToDate) * 100))}% ${monthTotal >= lastToDate ? "more" : "less"} than this time last month`
      : null;

  const todayValue = todays.length ? `${formatINR(today)} · ${todays.length} ${todays.length === 1 ? "entry" : "entries"}` : "Nothing logged";

  const html = [
    `<h3>Today · ${esc(dateLabel)}</h3>`,
    `<table bordered><tr><td>Spent today</td><td align="right"><b>${esc(todayValue)}</b></td></tr>` +
      `<tr><td>This month</td><td align="right"><b>${esc(formatINR(monthTotal))}</b></td></tr></table>`,
    vs ? `<p>${esc(vs)}</p>` : "",
    biggest.length
      ? `<ul>${biggest.map((b) => `<li>${esc(b.title.slice(0, 40))} · ${esc(formatINR(b.amount))}</li>`).join("")}</ul>`
      : "",
    warnings.length
      ? `<h3>Heads up</h3><ul>${warnings.map((w) => `<li><b>${esc(w.title)}</b>. ${esc(w.detail)}</li>`).join("")}</ul>`
      : "",
    dueBills.length
      ? `<h3>Bills</h3><ul>${dueBills.map((b) => `<li>${esc(b.name.slice(0, 40))} · ${esc(formatINR(b.amount))} · ${esc(when(b.days))}</li>`).join("")}</ul><p>Send /bills to mark one paid.</p>`
      : "",
    emi ? `<h3>Tomorrow</h3><p>EMI due: ${esc(emiLine ?? "")}. Send /emi to mark it paid.</p>` : "",
    `<footer>/insights off to mute</footer>`,
  ].join("");

  const text = [
    `Today · ${dateLabel}`,
    `Spent today: ${todayValue}`,
    `This month: ${formatINR(monthTotal)}${vs ? ` (${vs})` : ""}`,
    ...biggest.map((b) => `• ${b.title.slice(0, 40)} · ${formatINR(b.amount)}`),
    ...(warnings.length ? ["", "Heads up", ...warnings.map((w) => `⚠️ ${w.title}\n   ${w.detail}`)] : []),
    ...(dueBills.length ? ["", "Bills", ...dueBills.map((b) => `• ${b.name.slice(0, 40)} · ${formatINR(b.amount)} · ${when(b.days)}`), "Send /bills to mark one paid."] : []),
    ...(emi ? ["", `EMI due tomorrow: ${emiLine}. Send /emi to mark it paid.`] : []),
    "",
    "Send /insights off to mute these.",
  ].join("\n");

  return { html, text };
}
