/**
 * Period summary maths. Deliberately NOT a "use server" module: it takes a
 * userId, so it must only be called by trusted server code.
 */
import { displayTitle } from "@/lib/display-title";
import type mongoose from "mongoose";
import Transaction from "@/lib/models/transaction";
import Ledger from "@/lib/models/ledger";
import { hiddenRegexes } from "@/lib/hidden-categories";

export interface SummaryBucket {
  label: string;
  income: number;
  expense: number;
}

export interface PeriodSummary {
  fromISO: string;
  toISO: string;
  days: number;
  income: number;
  expense: number;
  net: number;
  savingsRate: number | null;
  txCount: number;
  avgPerDay: number;
  prev: { income: number; expense: number };
  categories: { category: string; amount: number; count: number }[];
  incomeSources: { category: string; amount: number }[];
  byPaymentMode: { mode: string; amount: number }[];
  /** Daily buckets for ranges up to ~3 months, monthly beyond that. */
  series: SummaryBucket[];
  seriesUnit: "day" | "month";
  topExpenses: { id: string; amount: number; note: string; category: string; dateISO: string }[];
  owed: { lent: number; borrowed: number; entries: number };
}

const DAY = 86400000;

/** Summary for [from, to] inclusive, dates as YYYY-MM-DD (server local time). */
export async function computePeriodSummary(
  userId: mongoose.Types.ObjectId,
  fromStr: string,
  toStr: string,
  hide: string[] = []
): Promise<PeriodSummary> {
  const [fy, fm, fd] = fromStr.split("-").map(Number);
  const [ty, tm, td] = toStr.split("-").map(Number);
  const from = new Date(fy, fm - 1, fd);
  const to = new Date(ty, tm - 1, td, 23, 59, 59, 999);
  const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / DAY));
  const prevTo = new Date(from.getTime() - 1);
  const prevFrom = new Date(from.getTime() - days * DAY);
  const catFilter = hide.length ? { category: { $nin: hiddenRegexes(hide) } } : {};

  const [txs, prevAgg, ledger] = await Promise.all([
    Transaction.find({
      userId,
      date: { $gte: from, $lte: to },
      type: { $in: ["income", "expense"] },
      ...catFilter,
    })
      .sort({ date: 1 })
      .lean(),
    Transaction.aggregate([
      {
        $match: {
          userId,
          date: { $gte: prevFrom, $lte: prevTo },
          type: { $in: ["income", "expense"] },
          ...catFilter,
        },
      },
      { $group: { _id: "$type", total: { $sum: "$amount" } } },
    ]),
    Ledger.find({ userId, date: { $gte: from, $lte: to } }).lean(),
  ]);

  const seriesUnit: "day" | "month" = days <= 92 ? "day" : "month";
  const keyOf = (d: Date) =>
    seriesUnit === "day"
      ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      : `${d.getFullYear()}-${d.getMonth()}`;

  // Pre-fill buckets so empty days/months still show.
  const series = new Map<string, SummaryBucket>();
  if (seriesUnit === "day") {
    for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
      series.set(keyOf(d), {
        label: d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
        income: 0,
        expense: 0,
      });
    }
  } else {
    for (let d = new Date(from.getFullYear(), from.getMonth(), 1); d <= to; d.setMonth(d.getMonth() + 1)) {
      series.set(keyOf(d), {
        label: d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }),
        income: 0,
        expense: 0,
      });
    }
  }

  let income = 0;
  let expense = 0;
  const cats = new Map<string, { category: string; amount: number; count: number }>();
  const incomeCats = new Map<string, number>();
  const modes = new Map<string, number>();

  for (const t of txs) {
    const bucket = series.get(keyOf(new Date(t.date)));
    if (t.type === "income") {
      income += t.amount;
      if (bucket) bucket.income += t.amount;
      incomeCats.set(t.category, (incomeCats.get(t.category) || 0) + t.amount);
    } else {
      expense += t.amount;
      if (bucket) bucket.expense += t.amount;
      const k = t.category.toLowerCase();
      const c = cats.get(k) ?? { category: t.category, amount: 0, count: 0 };
      c.amount += t.amount;
      c.count += 1;
      cats.set(k, c);
      const mode = t.paymentMode === "credit_card" ? "Credit card" : "Cash / UPI / bank";
      modes.set(mode, (modes.get(mode) || 0) + t.amount);
    }
  }

  const topExpenses = txs
    .filter((t) => t.type === "expense")
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5)
    .map((t) => ({
      id: String(t._id),
      amount: t.amount,
      note: displayTitle(t.note, t.counterparty) || t.category,
      category: t.category,
      dateISO: new Date(t.date).toISOString(),
    }));

  let lent = 0;
  let borrowed = 0;
  for (const e of ledger) {
    if (e.direction === "receivable") lent += e.amount;
    else borrowed += e.amount;
  }

  const prev = { income: 0, expense: 0 };
  for (const r of prevAgg as { _id: string; total: number }[]) {
    if (r._id === "income") prev.income = r.total;
    if (r._id === "expense") prev.expense = r.total;
  }

  return {
    fromISO: from.toISOString(),
    toISO: to.toISOString(),
    days,
    income,
    expense,
    net: income - expense,
    savingsRate: income > 0 ? Math.round(((income - expense) / income) * 100) : null,
    txCount: txs.length,
    avgPerDay: Math.round(expense / days),
    prev,
    categories: [...cats.values()].sort((a, b) => b.amount - a.amount),
    incomeSources: [...incomeCats.entries()]
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount),
    byPaymentMode: [...modes.entries()].map(([mode, amount]) => ({ mode, amount })),
    series: [...series.values()],
    seriesUnit,
    topExpenses,
    owed: { lent, borrowed, entries: ledger.length },
  };
}
