"use server";
import type { RecentTransaction } from "@/components/dashboard/recent-transactions";

import { auth, currentUser } from "@clerk/nextjs/server";
import connectToDatabase from "@/lib/db";
import Transaction from "@/lib/models/transaction";
import User from "@/lib/models/user";
import { istDateKey, istDayStart, istMonthStart, istParts, IST_TIMEZONE } from "@/lib/time";

export async function ensureUserInDb() {
  const { userId } = await auth();
  if (!userId) return null;

  await connectToDatabase();

  // Fast path: user already exists.
  const existing = await User.findOne({ clerkId: userId }).select("_id");
  if (existing) return existing._id;

  // First login. The dashboard fires ~10 data actions in parallel and each
  // calls this — so several requests race to create the same user. Use an
  // atomic upsert ($setOnInsert) and treat a duplicate-key loss as success by
  // re-fetching, so the E11000 race can never surface to the caller.
  const user = await currentUser();
  const email = user?.emailAddresses[0]?.emailAddress || `${userId}@placeholder.com`;

  try {
    const dbUser = await User.findOneAndUpdate(
      { clerkId: userId },
      {
        $setOnInsert: {
          clerkId: userId,
          email,
          firstName: user?.firstName || "",
          lastName: user?.lastName || "",
        },
      },
      { upsert: true, new: true }
    );
    return dbUser!._id;
  } catch (err) {
    // A concurrent request won the insert — the row now exists, so fetch it.
    if ((err as { code?: number } | null)?.code === 11000) {
      const dbUser = await User.findOne({ clerkId: userId }).select("_id");
      if (dbUser) return dbUser._id;
    }
    throw err;
  }
}

export async function getSummaryMetrics() {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { income: 0, expense: 0, balance: 0 };

  const startOfMonth = istMonthStart();

  const transactions = await Transaction.find({
    userId: userObjectId,
    date: { $gte: startOfMonth },
  });

  let income = 0;
  let expense = 0;

  transactions.forEach((tx) => {
    if (tx.type === "income") income += tx.amount;
    else if (tx.type === "expense") expense += tx.amount;
  });

  return { income, expense, balance: income - expense };
}

export async function getRecentTransactions(limit = 5) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return [];

  const transactions = await Transaction.find({ userId: userObjectId })
    .sort({ date: -1 })
    .limit(limit)
    .lean();

  return JSON.parse(JSON.stringify(transactions)) as RecentTransaction[];
}

export async function getCategoryBreakdown() {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return [];

  const startOfMonth = istMonthStart();

  const result = await Transaction.aggregate([
    {
      $match: {
        userId: userObjectId,
        type: "expense",
        date: { $gte: startOfMonth },
      },
    },
    {
      $group: {
        _id: "$category",
        total: { $sum: "$amount" },
        count: { $sum: 1 },
      },
    },
    {
      $sort: { total: -1 },
    },
  ]);

  // Merge case variants ("food" vs "Food"), keeping the capitalised spelling.
  const merged = new Map<string, { name: string; value: number; count: number }>();
  for (const r of result) {
    const name = String(r._id);
    const key = name.toLowerCase();
    const prev = merged.get(key);
    if (!prev) merged.set(key, { name, value: r.total, count: r.count });
    else {
      prev.value += r.total;
      prev.count += r.count;
      if (name[0] !== name[0]?.toLowerCase()) prev.name = name;
    }
  }
  return [...merged.values()].sort((a, b) => b.value - a.value);
}

export async function getTodaySummary() {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { totalSpent: 0, totalEarned: 0, transactionCount: 0 };

  const startOfDay = istDayStart();
  const endOfDay = istDayStart(1);

  const transactions = await Transaction.find({
    userId: userObjectId,
    date: { $gte: startOfDay, $lt: endOfDay },
  }).lean();

  let totalSpent = 0;
  let totalEarned = 0;

  transactions.forEach((tx) => {
    if (tx.type === "expense") totalSpent += tx.amount;
    else if (tx.type === "income") totalEarned += tx.amount;
  });

  return {
    totalSpent,
    totalEarned,
    transactionCount: transactions.length,
  };
}

export async function getDailySpendingChart() {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return [];

  const thirtyDaysAgo = istDayStart(-29);

  const result = await Transaction.aggregate([
    {
      $match: {
        userId: userObjectId,
        type: "expense",
        date: { $gte: thirtyDaysAgo },
      },
    },
    {
      $group: {
        _id: {
          $dateToString: { format: "%Y-%m-%d", date: "$date", timezone: IST_TIMEZONE },
        },
        total: { $sum: "$amount" },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  // Fill in missing days with 0
  const dailyData: { date: string; amount: number; label: string }[] = [];
  for (let i = 0; i < 30; i++) {
    const d = istDayStart(i - 29);
    const dateStr = istDateKey(d);
    const found = result.find((r) => r._id === dateStr);
    const label = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: IST_TIMEZONE }).format(d);
    dailyData.push({
      date: dateStr,
      amount: found ? found.total : 0,
      label,
    });
  }

  return dailyData;
}

export async function getUserBudget() {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return null;

  const { userId } = await auth();
  if (!userId) return null;

  const user = await User.findOne({ clerkId: userId }).lean();
  return user?.monthlyBudget || null;
}

export async function setMonthlyBudget(amount: number) {
  const { userId } = await auth();
  if (!userId) return { success: false, error: "Unauthorized" };

  await connectToDatabase();
  await User.updateOne({ clerkId: userId }, { $set: { monthlyBudget: amount } });

  const { revalidatePath } = await import("next/cache");
  revalidatePath("/dashboard");

  return { success: true };
}


export interface OverviewTrends {
  /** Today's day of the IST month, 1-based. */
  today: number;
  daysInMonth: number;
  monthLabel: string;
  lastMonthLabel: string;
  /** Expense per day of this month, up to today. */
  thisMonth: number[];
  /** Expense per day of the whole previous month. */
  lastMonth: number[];
  /** Oldest first; the last entry is the current month. */
  months: { label: string; income: number; expense: number }[];
}

/** Six months of totals plus day-by-day spending for this month and last. */
export async function getOverviewTrends(): Promise<OverviewTrends> {
  const { day: today, daysInMonth, year, month } = istParts();
  const name = (offset: number, style: "short" | "long") =>
    new Intl.DateTimeFormat("en-IN", { month: style, timeZone: IST_TIMEZONE }).format(istMonthStart(offset));
  const keys = Array.from({ length: 6 }, (_, i) => istDateKey(istMonthStart(i - 5)).slice(0, 7));
  const prevDays = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const trends: OverviewTrends = {
    today,
    daysInMonth,
    monthLabel: name(0, "long"),
    lastMonthLabel: name(-1, "long"),
    thisMonth: Array<number>(today).fill(0),
    lastMonth: Array<number>(prevDays).fill(0),
    months: keys.map((_, i) => ({ label: name(i - 5, "short"), income: 0, expense: 0 })),
  };

  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return trends;

  const rows: { _id: { day: string; type: string }; total: number }[] = await Transaction.aggregate([
    {
      $match: {
        userId: userObjectId,
        type: { $in: ["income", "expense"] },
        date: { $gte: istMonthStart(-5), $lt: istMonthStart(1) },
      },
    },
    {
      $group: {
        _id: {
          day: { $dateToString: { format: "%Y-%m-%d", date: "$date", timezone: IST_TIMEZONE } },
          type: "$type",
        },
        total: { $sum: "$amount" },
      },
    },
  ]);

  for (const { _id, total } of rows) {
    const index = keys.indexOf(_id.day.slice(0, 7));
    if (index === -1) continue;
    const type = _id.type === "income" ? "income" : "expense";
    trends.months[index][type] += total;
    if (type !== "expense") continue;
    const i = Number(_id.day.slice(8)) - 1;
    if (index === 5 && i < today) trends.thisMonth[i] += total;
    if (index === 4) trends.lastMonth[i] += total;
  }

  return trends;
}

export interface CategoryChange {
  name: string;
  now: number;
  before: number;
}

/** Spending per category: this month so far against the same days last month. */
export async function getCategoryComparison(): Promise<CategoryChange[]> {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return [];

  const lastStart = istMonthStart(-1);
  const thisStart = istMonthStart();
  const lastEnd = new Date(Math.min(lastStart.getTime() + (istDayStart(1).getTime() - thisStart.getTime()), thisStart.getTime()));

  const rows: { _id: { name: string; current: boolean }; total: number }[] = await Transaction.aggregate([
    {
      $match: {
        userId: userObjectId,
        type: "expense",
        $or: [{ date: { $gte: thisStart, $lt: istDayStart(1) } }, { date: { $gte: lastStart, $lt: lastEnd } }],
      },
    },
    {
      $group: {
        _id: { name: { $toLower: "$category" }, current: { $gte: ["$date", thisStart] } },
        total: { $sum: "$amount" },
      },
    },
  ]);

  const byName = new Map<string, CategoryChange>();
  for (const { _id, total } of rows) {
    const row = byName.get(_id.name) ?? { name: _id.name, now: 0, before: 0 };
    row[_id.current ? "now" : "before"] += total;
    byName.set(_id.name, row);
  }
  return [...byName.values()].sort((a, b) => Math.max(b.now, b.before) - Math.max(a.now, a.before));
}
