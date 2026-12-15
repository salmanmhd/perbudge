import mongoose from "mongoose";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import Transaction from "@/lib/models/transaction";
import Loan from "@/lib/models/loan";
import Account from "@/lib/models/account";
import Ledger from "@/lib/models/ledger";
import User, { type IUser } from "@/lib/models/user";
import { auth } from "@clerk/nextjs/server";
import {
  formatINR,
  loanOutstanding,
  loanRemainingEmis,
  ledgerOutstanding,
  bucketForCategory,
} from "@/lib/finance";
import { computeSpendingInsights } from "@/lib/spending-insights";
import { istDateKey, istDayStart, istMonthStart, istParts } from "@/lib/time";

export interface FinancialSnapshot {
  displayName: string;
  monthlyIncome: number;
  savingsTargetPct: number;
  financialGoals?: string;
  monthIncome: number;
  monthExpense: number;
  categorySpend: { category: string; amount: number }[];
  bucketSpend: { needs: number; wants: number; savings: number };
  monthlyEmiTotal: number;
  loans: { name: string; emiAmount: number; remainingEmis: number; outstanding: number }[];
  creditCards: { name: string; cycleSpend: number; creditLimit?: number; utilizationPct?: number }[];
  receivable: number;
  payable: number;
  recentCount: number;
  lastMonthSpend: number;
  lastMonthCategorySpend: { category: string; amount: number }[];
  last7Spend: number;
  prev7Spend: number;
  categoryLimits: { category: string; limit: number; spent: number }[];
  /** Newest first. */
  recent: { date: string; type: string; category: string; amount: number; note: string }[];
  /** Rule-based observations, already checked against the data. */
  patterns: string[];
}

/**
 * Core snapshot computation for a resolved user. No auth/session dependency —
 * safe to call from the weekly-report cron for any user.
 */
export async function computeSnapshotForUser(
  userObjectId: mongoose.Types.ObjectId,
  userDoc: Pick<IUser, "firstName"> & Partial<IUser> | null
): Promise<FinancialSnapshot> {
  const startOfMonth = istMonthStart();
  const startOfLastMonth = istMonthStart(-1);
  const last7Start = istDayStart(-6);
  const prev7Start = istDayStart(-13);

  const [txs, loans, cards, ledgerRows, recentCount, ccSpendAgg, insights] =
    await Promise.all([
      Transaction.find({ userId: userObjectId, date: { $gte: startOfLastMonth } })
        .sort({ date: -1 })
        .lean(),
      Loan.find({ userId: userObjectId, status: "active" }).lean(),
      Account.find({ userId: userObjectId, type: "credit_card", archived: false }).lean(),
      Ledger.find({ userId: userObjectId, status: "open" }).lean(),
      Transaction.countDocuments({ userId: userObjectId }),
      Transaction.aggregate([
        {
          $match: {
            userId: userObjectId,
            type: "expense",
            paymentMode: "credit_card",
            date: { $gte: startOfMonth },
          },
        },
        { $group: { _id: "$accountId", total: { $sum: "$amount" } } },
      ]),
      computeSpendingInsights(userObjectId),
    ]);

  let monthIncome = 0;
  let monthExpense = 0;
  let lastMonthSpend = 0;
  let last7Spend = 0;
  let prev7Spend = 0;
  const catMap: Record<string, number> = {};
  const lastCatMap: Record<string, number> = {};
  const bucketSpend = { needs: 0, wants: 0, savings: 0 };

  for (const tx of txs) {
    const thisMonth = tx.date >= startOfMonth;
    if (tx.type === "income") {
      if (thisMonth) monthIncome += tx.amount;
      continue;
    }
    if (tx.type !== "expense") continue;
    const c = String(tx.category).toLowerCase();
    if (tx.date >= last7Start) last7Spend += tx.amount;
    else if (tx.date >= prev7Start) prev7Spend += tx.amount;
    if (thisMonth) {
      monthExpense += tx.amount;
      catMap[c] = (catMap[c] || 0) + tx.amount;
      bucketSpend[bucketForCategory(c)] += tx.amount;
    } else {
      lastMonthSpend += tx.amount;
      lastCatMap[c] = (lastCatMap[c] || 0) + tx.amount;
    }
  }

  const ranked = (map: Record<string, number>) =>
    Object.entries(map)
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);
  const categorySpend = ranked(catMap);

  const spendByCard: Record<string, number> = {};
  let genericCcSpend = 0;
  for (const r of ccSpendAgg as { _id: unknown; total: number }[]) {
    if (r._id) spendByCard[String(r._id)] = r.total;
    else genericCcSpend += r.total;
  }

  const creditCards = cards.map((c, i) => {
    const cycleSpend = spendByCard[String(c._id)] ?? (i === 0 ? genericCcSpend : 0);
    // EMIs charged to the card hold their balance against the limit too.
    const emiOutstanding = loans
      .filter((l) => l.accountId && String(l.accountId) === String(c._id))
      .reduce((sum, l) => sum + loanOutstanding(l), 0);
    return {
      name: c.name,
      cycleSpend,
      creditLimit: c.creditLimit,
      utilizationPct:
        c.creditLimit && c.creditLimit > 0
          ? Math.round(((cycleSpend + emiOutstanding) / c.creditLimit) * 100)
          : undefined,
    };
  });

  let receivable = 0;
  let payable = 0;
  for (const e of ledgerRows) {
    const out = ledgerOutstanding(e);
    if (e.direction === "receivable") receivable += out;
    else payable += out;
  }

  const loanViews = loans.map((l) => ({
    name: l.name,
    emiAmount: l.emiAmount,
    remainingEmis: loanRemainingEmis(l),
    outstanding: loanOutstanding(l),
  }));

  return {
    displayName: userDoc?.firstName || "there",
    monthlyIncome: userDoc?.monthlyIncome || 0,
    savingsTargetPct: userDoc?.savingsTargetPct ?? 20,
    financialGoals: userDoc?.financialGoals,
    monthIncome,
    monthExpense,
    categorySpend,
    bucketSpend,
    monthlyEmiTotal: loanViews.reduce((s, l) => s + l.emiAmount, 0),
    loans: loanViews,
    creditCards,
    receivable,
    payable,
    recentCount,
    lastMonthSpend,
    lastMonthCategorySpend: ranked(lastCatMap),
    last7Spend,
    prev7Spend,
    categoryLimits: (userDoc?.categoryBudgets ?? [])
      .filter((b) => b.limit > 0)
      .map((b) => ({
        category: b.category,
        limit: b.limit,
        spent: catMap[b.category.toLowerCase()] || 0,
      })),
    recent: txs.slice(0, 20).map((t) => ({
      date: istDateKey(t.date),
      type: t.type,
      category: t.category,
      amount: t.amount,
      note: (t.note || "").slice(0, 60),
    })),
    patterns: insights.map((i) => `${i.title}. ${i.detail}`),
  };
}

/** Snapshot for the currently authenticated user. */
export async function getFinancialSnapshot(): Promise<FinancialSnapshot | null> {
  const userObjectId = await ensureUserInDb();
  const { userId } = await auth();
  if (!userObjectId || !userId) return null;
  const userDoc = await User.findOne({ clerkId: userId }).lean();
  return computeSnapshotForUser(userObjectId, userDoc);
}

/** Turn a snapshot into an LLM-readable brief. */
export function formatSnapshotContext(s: FinancialSnapshot): string {
  const { day, daysInMonth } = istParts();
  const daysLeft = daysInMonth - day + 1;
  const lines: string[] = [];
  const section = (title: string, rows: string[]) => {
    if (rows.length) lines.push("", title, ...rows);
  };

  lines.push(`User: ${s.displayName}. All amounts in INR.`);
  lines.push(`Today: ${istDateKey()} (day ${day} of ${daysInMonth}, ${daysLeft} days left including today).`);
  if (s.monthlyIncome) {
    const savings = Math.round((s.monthlyIncome * s.savingsTargetPct) / 100);
    const safe = s.monthlyIncome - s.monthlyEmiTotal - savings - s.monthExpense;
    const perDay = safe > 0 ? `, about ${formatINR(Math.floor(safe / daysLeft))} a day` : "";
    lines.push(
      `Stated monthly income: ${formatINR(s.monthlyIncome)}. Savings target: ${s.savingsTargetPct}% (${formatINR(savings)}).`,
      `Safe to spend for the rest of this month (income - EMIs - savings target - spent): ${formatINR(safe)}${perDay}.`
    );
  } else {
    lines.push("Monthly income: not set, so safe-to-spend cannot be worked out.");
  }
  if (s.financialGoals) lines.push(`Their goals: ${s.financialGoals}`);

  section("THIS MONTH SO FAR:", [
    `- Income logged: ${formatINR(s.monthIncome)}`,
    `- Expenses (EMIs not included): ${formatINR(s.monthExpense)}`,
    `- Needs: ${formatINR(s.bucketSpend.needs)}, Wants: ${formatINR(s.bucketSpend.wants)}`,
  ]);
  section(
    "THIS MONTH BY CATEGORY:",
    s.categorySpend.slice(0, 8).map((c) => `- ${c.category}: ${formatINR(c.amount)}`)
  );
  section(
    "CATEGORY LIMITS (spent / limit):",
    s.categoryLimits.map(
      (c) => `- ${c.category}: ${formatINR(c.spent)} / ${formatINR(c.limit)} (${Math.round((c.spent / c.limit) * 100)}%)`
    )
  );
  section("COMPARISON:", [
    `- Last month, whole month: ${formatINR(s.lastMonthSpend)}`,
    ...s.lastMonthCategorySpend.slice(0, 8).map((c) => `- Last month ${c.category}: ${formatINR(c.amount)}`),
    `- Last 7 days: ${formatINR(s.last7Spend)}`,
    `- The 7 days before that: ${formatINR(s.prev7Spend)}`,
  ]);
  section("PATTERNS ALREADY DETECTED:", s.patterns.slice(0, 6).map((p) => `- ${p}`));
  section(
    `EMIs / LOANS (monthly outflow ${formatINR(s.monthlyEmiTotal)}):`,
    s.loans.map(
      (l) => `- ${l.name}: ${formatINR(l.emiAmount)}/month, ${l.remainingEmis} EMIs left, about ${formatINR(l.outstanding)} outstanding`
    )
  );
  section(
    "CREDIT CARDS (spend this month):",
    s.creditCards.map((c) => {
      const util = c.utilizationPct !== undefined ? ` (${c.utilizationPct}% of limit)` : "";
      return `- ${c.name}: ${formatINR(c.cycleSpend)}${util}`;
    })
  );
  if (s.receivable || s.payable) {
    section("OWED:", [`- Others owe them ${formatINR(s.receivable)}; they owe others ${formatINR(s.payable)}.`]);
  }
  section(
    "LATEST TRANSACTIONS (newest first):",
    s.recent.map((t) => `- ${t.date} ${t.type} ${formatINR(t.amount)} ${t.category}${t.note ? `: ${t.note}` : ""}`)
  );
  return lines.join("\n");
}

/** Context for the current user, or "" when they have nothing recorded. */
export async function buildAiContext(): Promise<string> {
  const s = await getFinancialSnapshot();
  return !s || s.recentCount === 0 ? "" : formatSnapshotContext(s);
}
