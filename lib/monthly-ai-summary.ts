/**
 * Monthly AI recap. Generated once per finished month (by the 1st-of-month
 * cron, or on first view of that month) and stored. Not a "use server" module.
 */
import type mongoose from "mongoose";
import MonthlySummary from "@/lib/models/monthly-summary";
import Loan from "@/lib/models/loan";
import { computePeriodSummary } from "@/lib/period-summary";
import { generateWithModelFallback } from "@/lib/ai-audit";
import { formatINR, loanRemainingEmis } from "@/lib/finance";

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM" of the month before `d`. */
export function previousMonthKey(d: Date = new Date()): string {
  const p = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  return `${p.getFullYear()}-${pad(p.getMonth() + 1)}`;
}

/** True when the month has fully ended. */
export function isFinishedMonth(month: string, now: Date = new Date()): boolean {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 1) <= now;
}

export async function getStoredMonthlySummary(userId: mongoose.Types.ObjectId, month: string) {
  return MonthlySummary.findOne({ userId, month }).lean();
}

/**
 * Returns the stored recap, generating it first if missing. Returns null when
 * the month has no activity, isn't finished, or the AI is unavailable.
 */
export async function ensureMonthlySummary(
  userId: mongoose.Types.ObjectId,
  month: string,
  firstName?: string
): Promise<{ text: string; created: boolean } | null> {
  if (!/^\d{4}-\d{2}$/.test(month) || !isFinishedMonth(month)) return null;
  const existing = await getStoredMonthlySummary(userId, month);
  if (existing) return { text: existing.text, created: false };

  const [y, m] = month.split("-").map(Number);
  const from = `${month}-01`;
  const to = `${month}-${pad(new Date(y, m, 0).getDate())}`;
  const s = await computePeriodSummary(userId, from, to);
  if (s.txCount === 0) return null;

  const loans = await Loan.find({ userId, status: "active" }).lean();
  const monthName = new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  const lines = [
    `Month: ${monthName}${firstName ? ` · User: ${firstName}` : ""}`,
    `Income: ${formatINR(s.income)} (previous month ${formatINR(s.prev.income)})`,
    `Spent: ${formatINR(s.expense)} across ${s.txCount} transactions (previous month ${formatINR(s.prev.expense)})`,
    `Net: ${formatINR(s.net)}${s.savingsRate !== null ? `, saved ${s.savingsRate}% of income` : ""}`,
    `Average spend per day: ${formatINR(s.avgPerDay)}`,
    "Spending by category:",
    ...s.categories.slice(0, 10).map((c) => `- ${c.category}: ${formatINR(c.amount)} (${c.count} txns)`),
    "Biggest expenses:",
    ...s.topExpenses.map((t) => `- ${t.note} (${t.category}): ${formatINR(t.amount)}`),
    ...(s.byPaymentMode.length
      ? ["Paid with:", ...s.byPaymentMode.map((p) => `- ${p.mode}: ${formatINR(p.amount)}`)]
      : []),
    ...(s.owed.entries ? [`Lent ${formatINR(s.owed.lent)}, borrowed ${formatINR(s.owed.borrowed)} this month`] : []),
    ...(loans.length
      ? [
          "Active loans:",
          ...loans.map((l) => `- ${l.name}: ${formatINR(l.emiAmount)}/month, ${loanRemainingEmis(l)} EMIs left`),
        ]
      : []),
  ];

  const res = await generateWithModelFallback(lines.join("\n"), {
    systemInstruction:
      "You are Perbudge's personal finance co-pilot writing a month-end recap for an Indian user. " +
      "Write 4-6 short lines, each starting with '• ': how the month went overall (with numbers), " +
      "the biggest change vs the previous month, what went well, what to watch, and one concrete " +
      "action for next month. Use ₹. Plain text only, no Markdown or headings. Warm but direct. " +
      "Don't recommend specific investment products.",
    temperature: 0.5,
  });
  if (!res.success || !res.text) return null;

  try {
    await MonthlySummary.create({ userId, month, text: res.text, aiModel: res.modelUsed ?? undefined });
  } catch {
    // Another request generated it at the same time: keep that one.
    const again = await getStoredMonthlySummary(userId, month);
    if (again) return { text: again.text, created: false };
  }
  return { text: res.text, created: true };
}
