/**
 * Period summary maths. Deliberately NOT a "use server" module: it takes a
 * userId, so it must only be called by trusted server code.
 */
import { displayTitle, titleKey } from "@/lib/display-title";
import type mongoose from "mongoose";
import Transaction from "@/lib/models/transaction";
import Ledger from "@/lib/models/ledger";
import { hiddenRegexes } from "@/lib/hidden-categories";
import { IST_TIMEZONE, istDateKey, istRange } from "@/lib/time";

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
  /** Daily buckets up to ~3 months, monthly up to 2 years, yearly beyond. */
  series: SummaryBucket[];
  seriesUnit: "day" | "month" | "year";
  /** Who (or what) the most money went to. */
  payees: { name: string; amount: number; count: number }[];
  topExpenses: { id: string; amount: number; note: string; category: string; dateISO: string }[];
  owed: { lent: number; borrowed: number; entries: number };
}

const DAY = 86400000;

const round = (n: number) => Math.round(n * 100) / 100;

/** Every bucket from the first day to the last, so empty ones still show. */
function emptySeries(fromStr: string, toStr: string, unit: PeriodSummary["seriesUnit"]) {
  const series = new Map<string, SummaryBucket>();
  const size = { day: 10, month: 7, year: 4 }[unit];
  const format: Intl.DateTimeFormatOptions = {
    day: { day: "numeric", month: "short" },
    month: { month: "short", year: "2-digit" },
    year: { year: "numeric" },
  }[unit] as Intl.DateTimeFormatOptions;
  const end = Date.parse(`${toStr}T00:00:00Z`);
  for (let at = Date.parse(`${fromStr}T00:00:00Z`); at <= end; at += DAY) {
    const date = new Date(at);
    const key = date.toISOString().slice(0, size);
    if (!series.has(key)) {
      series.set(key, {
        label: date.toLocaleDateString("en-IN", { ...format, timeZone: "UTC" }),
        income: 0,
        expense: 0,
      });
    }
  }
  return series;
}

/**
 * Summary for [from, to] inclusive, India-time days as YYYY-MM-DD. The database
 * does the adding up, so a period of many years costs about the same as a month.
 */
export async function computePeriodSummary(
  userId: mongoose.Types.ObjectId,
  fromStr: string,
  toStr: string,
  hide: string[] = []
): Promise<PeriodSummary> {
  const { from, to } = istRange(fromStr, toStr);
  const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / DAY));
  const seriesUnit: PeriodSummary["seriesUnit"] = days <= 92 ? "day" : days <= 731 ? "month" : "year";

  // A calendar year is compared with the one before it. While it is still
  // running, only with the same stretch: January alone can't match a full year.
  const year = Number(fromStr.slice(0, 4));
  const wholeYear = fromStr === `${year}-01-01` && toStr === `${year}-12-31`;
  const today = istDateKey();
  const reached = today >= fromStr && today < toStr ? today : toStr;
  const before = wholeYear ? istRange(`${year - 1}-01-01`, `${year - 1}${reached.slice(4)}`) : null;
  const prevTo = before?.to ?? new Date(from.getTime() - 1);
  const prevFrom = before?.from ?? new Date(from.getTime() - days * DAY);

  const catFilter = hide.length ? { category: { $nin: hiddenRegexes(hide) } } : {};
  const match = { userId, date: { $gte: from, $lte: to }, type: { $in: ["income", "expense"] as const }, ...catFilter };
  const sum = { total: { $sum: "$amount" }, count: { $sum: 1 } };
  const bucketKey = {
    $dateToString: {
      format: { day: "%Y-%m-%d", month: "%Y-%m", year: "%Y" }[seriesUnit],
      date: "$date",
      timezone: IST_TIMEZONE,
    },
  };

  const [groups, names, biggest, prevAgg, ledger] = await Promise.all([
    Transaction.aggregate<{
      _id: { type: "income" | "expense"; category: string; mode?: string; key: string };
      total: number;
      count: number;
    }>([
      { $match: match },
      { $group: { _id: { type: "$type", category: "$category", mode: "$paymentMode", key: bucketKey }, ...sum } },
    ]),
    Transaction.aggregate<{ _id: { note?: string; counterparty?: string }; total: number; count: number }>([
      { $match: { ...match, type: "expense" } },
      { $group: { _id: { note: "$note", counterparty: "$counterparty" }, ...sum } },
    ]),
    Transaction.find({ ...match, type: "expense" }).sort({ amount: -1, date: 1 }).limit(5).lean(),
    Transaction.aggregate<{ _id: string; total: number }>([
      { $match: { ...match, date: { $gte: prevFrom, $lte: prevTo } } },
      { $group: { _id: "$type", total: { $sum: "$amount" } } },
    ]),
    Ledger.find({ userId, date: { $gte: from, $lte: to } }).lean(),
  ]);

  const series = emptySeries(fromStr, toStr, seriesUnit);
  let income = 0;
  let expense = 0;
  let txCount = 0;
  const cats = new Map<string, { category: string; amount: number; count: number }>();
  const incomeCats = new Map<string, number>();
  const modes = new Map<string, number>();

  for (const { _id, total, count } of groups) {
    txCount += count;
    const bucket = series.get(_id.key);
    if (_id.type === "income") {
      income += total;
      if (bucket) bucket.income = round(bucket.income + total);
      incomeCats.set(_id.category, (incomeCats.get(_id.category) || 0) + total);
    } else {
      expense += total;
      if (bucket) bucket.expense = round(bucket.expense + total);
      const k = _id.category.toLowerCase();
      const c = cats.get(k) ?? { category: _id.category, amount: 0, count: 0 };
      c.amount = round(c.amount + total);
      c.count += count;
      cats.set(k, c);
      const mode = _id.mode === "credit_card" ? "Credit card" : "Cash / UPI / bank";
      modes.set(mode, round((modes.get(mode) || 0) + total));
    }
  }

  // Bank text for the same payee differs a little from one payment to the next.
  const payees = new Map<string, { name: string; amount: number; count: number }>();
  for (const { _id, total, count } of names) {
    const name = displayTitle(_id.note, _id.counterparty);
    if (!name) continue;
    const key = titleKey(name);
    const p = payees.get(key) ?? { name, amount: 0, count: 0 };
    p.amount = round(p.amount + total);
    p.count += count;
    payees.set(key, p);
  }

  let lent = 0;
  let borrowed = 0;
  for (const e of ledger) {
    if (e.direction === "receivable") lent += e.amount;
    else borrowed += e.amount;
  }

  const prev = { income: 0, expense: 0 };
  for (const r of prevAgg) {
    if (r._id === "income") prev.income = r.total;
    if (r._id === "expense") prev.expense = r.total;
  }

  // Over a long period that isn't finished, the days still to come don't count.
  const elapsed =
    days > 92 ? Math.max(1, Math.round((Math.min(to.getTime(), istRange(today, today).to.getTime()) - from.getTime()) / DAY)) : days;

  return {
    fromISO: from.toISOString(),
    toISO: to.toISOString(),
    days,
    income: round(income),
    expense: round(expense),
    net: round(income - expense),
    savingsRate: income > 0 ? Math.round(((income - expense) / income) * 100) : null,
    txCount,
    avgPerDay: Math.round(expense / elapsed),
    prev,
    categories: [...cats.values()].sort((a, b) => b.amount - a.amount),
    incomeSources: [...incomeCats.entries()]
      .map(([category, amount]) => ({ category, amount: round(amount) }))
      .sort((a, b) => b.amount - a.amount),
    byPaymentMode: [...modes.entries()].map(([mode, amount]) => ({ mode, amount })),
    series: [...series.values()],
    seriesUnit,
    payees: [...payees.values()].sort((a, b) => b.amount - a.amount).slice(0, 8),
    topExpenses: biggest.map((t) => ({
      id: String(t._id),
      amount: t.amount,
      note: displayTitle(t.note, t.counterparty) || t.category,
      category: t.category,
      dateISO: new Date(t.date).toISOString(),
    })),
    owed: { lent, borrowed, entries: ledger.length },
  };
}
