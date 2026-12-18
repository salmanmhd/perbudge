"use server";

import { revalidatePath } from "next/cache";
import type mongoose from "mongoose";
import { auth } from "@clerk/nextjs/server";
import connectToDatabase from "@/lib/db";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { getMonthlyEmiTotal } from "@/lib/actions/loans";
import User from "@/lib/models/user";
import Transaction from "@/lib/models/transaction";
import Ledger from "@/lib/models/ledger";
import Loan from "@/lib/models/loan";
import { ledgerOutstanding, loanRemainingEmis } from "@/lib/finance";
import { bucketForCategory, round2, type BudgetBucket } from "@/lib/finance";
import type { ICategoryBudget, BudgetMethod, IUser, IPlannedExpense } from "@/lib/models/user";
import { istMonthStart, istParts } from "@/lib/time";

/** An open owed/lent entry that has a due date. */
export interface ForecastDue {
  id: string;
  name: string;
  amount: number;
  dueISO: string;
  direction: "receivable" | "payable";
}

export interface MonthForecast {
  planned: IPlannedExpense[];
  includePayable: boolean;
  includeReceivable: boolean;
  /** All open dues with a due date; the client picks the ones in the chosen month. */
  dues: ForecastDue[];
  /** Active loans; EMI counts for month offset k while remainingEmis > k. */
  loans: { name: string; emiAmount: number; remainingEmis: number; paidThisMonth: boolean }[];
}

export interface CategoryBudgetView {
  category: string;
  limit: number;
  spent: number;
}

export interface BucketView {
  bucket: BudgetBucket;
  targetPct: number;
  targetAmount: number;
  spent: number;
}

export interface BudgetPlan {
  monthlyIncome: number;
  budgetMethod: BudgetMethod;
  savingsTargetPct: number;
  financialGoals?: string;
  categoryBudgets: CategoryBudgetView[];
  buckets: BucketView[];
  totalSpent: number;
  totalBudgeted: number;
  /** income - totalSpent, i.e. what's left to save this month */
  projectedSavings: number;
  /** Day of month so far (1-based) and total days in this month. */
  daysElapsed: number;
  daysInMonth: number;
  /** Spend extrapolated to month-end at the current daily pace. */
  projectedMonthEndSpend: number;
  /** ── Money-flow ── */
  /** Fixed monthly EMI outflow, pulled from active loans. */
  monthlyEmiTotal: number;
  /** income × savingsTargetPct, the amount to set aside. */
  savingsTargetAmount: number;
  /** income − EMIs − savings target = what's free for everyday spending. */
  discretionaryBudget: number;
  /** discretionaryBudget − everyday spend so far (can go negative). */
  safeToSpendLeft: number;
  forecast: MonthForecast;
}

async function forecastInputs(userObjectId: mongoose.Types.ObjectId) {
  const [rows, loans, paidIds] = await Promise.all([
    Ledger.find({ userId: userObjectId, status: "open", dueDate: { $exists: true, $ne: null } })
      .sort({ dueDate: 1 })
      .lean(),
    Loan.find({ userId: userObjectId, status: "active" }).lean(),
    // EMIs already recorded this month, so the forecast does not count them again.
    Transaction.distinct("link.id", { userId: userObjectId, "link.kind": "loan", date: { $gte: istMonthStart() } }),
  ]);
  const paid = new Set(paidIds.map(String));
  const dues: ForecastDue[] = rows
    .map((r) => ({
      id: String(r._id),
      name: r.counterpartyName,
      amount: ledgerOutstanding(r),
      dueISO: new Date(r.dueDate!).toISOString(),
      direction: r.direction,
    }))
    .filter((d) => d.amount > 0);
  return {
    dues,
    loans: loans.map((l) => ({
      name: l.name,
      emiAmount: l.emiAmount,
      remainingEmis: loanRemainingEmis(l),
      paidThisMonth: paid.has(String(l._id)),
    })),
  };
}

async function monthCategorySpend(userObjectId: mongoose.Types.ObjectId): Promise<Record<string, number>> {
  const startOfMonth = istMonthStart();
  // An EMI payment is already counted as the fixed monthly EMI, so it is left
  // out of everyday spending here. Closed loans are not reserved, so theirs stays in.
  const activeLoanIds = await Loan.distinct("_id", { userId: userObjectId, status: "active" });
  const agg = await Transaction.aggregate([
    {
      $match: {
        userId: userObjectId,
        type: "expense",
        date: { $gte: startOfMonth },
        $nor: [{ "link.kind": "loan", "link.id": { $in: activeLoanIds } }],
      },
    },
    { $group: { _id: "$category", total: { $sum: "$amount" } } },
  ]);
  const map: Record<string, number> = {};
  // Sum case variants ("food" from old Telegram entries + "Food").
  for (const r of agg) {
    const key = String(r._id).toLowerCase();
    map[key] = (map[key] || 0) + r.total;
  }
  return map;
}

export async function getBudgetPlan(): Promise<BudgetPlan> {
  const userObjectId = await ensureUserInDb();
  const { userId } = await auth();
  const { day: daysElapsed, daysInMonth } = istParts();
  const empty: BudgetPlan = {
    monthlyIncome: 0,
    budgetMethod: "50-30-20",
    savingsTargetPct: 20,
    categoryBudgets: [],
    buckets: [],
    totalSpent: 0,
    totalBudgeted: 0,
    projectedSavings: 0,
    daysElapsed,
    daysInMonth,
    projectedMonthEndSpend: 0,
    monthlyEmiTotal: 0,
    savingsTargetAmount: 0,
    discretionaryBudget: 0,
    safeToSpendLeft: 0,
    forecast: {
      planned: [],
      includePayable: true,
      includeReceivable: false,
      dues: [],
      loans: [],
    },
  };
  if (!userObjectId || !userId) return empty;

  const [user, spendByCategory, monthlyEmiTotal, dues] = await Promise.all([
    User.findOne({ clerkId: userId }).lean(),
    monthCategorySpend(userObjectId),
    getMonthlyEmiTotal(),
    forecastInputs(userObjectId),
  ]);

  const income = user?.monthlyIncome || 0;
  const method: BudgetMethod = user?.budgetMethod || "50-30-20";
  const savingsTargetPct = user?.savingsTargetPct ?? 20;

  const categoryBudgets: CategoryBudgetView[] = (user?.categoryBudgets || []).map(
    (cb: ICategoryBudget) => ({
      category: cb.category,
      limit: cb.limit,
      spent: spendByCategory[cb.category.toLowerCase()] || 0,
    })
  );

  // 50/30/20 buckets from live spend
  const bucketSpend: Record<BudgetBucket, number> = { needs: 0, wants: 0, savings: 0 };
  for (const [cat, amt] of Object.entries(spendByCategory)) {
    bucketSpend[bucketForCategory(cat)] += amt;
  }

  // EMIs are a "need" the user committed to — fold them into the needs bucket
  // so the 50/30/20 view reflects real fixed obligations, not just logged spend.
  const buckets: BucketView[] = [
    { bucket: "needs", targetPct: 50, targetAmount: income * 0.5, spent: bucketSpend.needs + monthlyEmiTotal },
    { bucket: "wants", targetPct: 30, targetAmount: income * 0.3, spent: bucketSpend.wants },
    { bucket: "savings", targetPct: 20, targetAmount: income * 0.2, spent: 0 },
  ];

  const totalSpent = Object.values(spendByCategory).reduce((a, b) => a + b, 0);
  const totalBudgeted = categoryBudgets.reduce((a, b) => a + b.limit, 0);
  const projectedMonthEndSpend =
    daysElapsed > 0 ? Math.round((totalSpent / daysElapsed) * daysInMonth) : totalSpent;

  const savingsTargetAmount = round2((income * savingsTargetPct) / 100);
  const discretionaryBudget = Math.max(0, income - monthlyEmiTotal - savingsTargetAmount);
  const safeToSpendLeft = round2(discretionaryBudget - totalSpent);

  return {
    monthlyIncome: income,
    budgetMethod: method,
    savingsTargetPct,
    financialGoals: user?.financialGoals,
    categoryBudgets,
    buckets,
    totalSpent,
    totalBudgeted,
    projectedSavings: income - totalSpent,
    daysElapsed,
    daysInMonth,
    projectedMonthEndSpend,
    monthlyEmiTotal,
    savingsTargetAmount,
    discretionaryBudget,
    safeToSpendLeft,
    forecast: {
      planned: (user?.plannedExpenses || []).map((p) => ({ label: p.label, amount: p.amount })),
      includePayable: user?.forecastIncludePayable ?? true,
      includeReceivable: user?.forecastIncludeReceivable ?? false,
      ...dues,
    },
  };
}

export async function updateBudgetPlan(data: {
  monthlyIncome?: number;
  budgetMethod?: BudgetMethod;
  savingsTargetPct?: number;
  financialGoals?: string;
  categoryBudgets?: ICategoryBudget[];
  plannedExpenses?: IPlannedExpense[];
  forecastIncludePayable?: boolean;
  forecastIncludeReceivable?: boolean;
}) {
  const { userId } = await auth();
  if (!userId) return { success: false, error: "Unauthorized" };

  await connectToDatabase();
  const update: Partial<IUser> = {};
  if (data.monthlyIncome !== undefined) update.monthlyIncome = round2(Number(data.monthlyIncome) || 0);
  if (data.budgetMethod !== undefined) update.budgetMethod = data.budgetMethod;
  if (data.savingsTargetPct !== undefined) update.savingsTargetPct = data.savingsTargetPct;
  if (data.financialGoals !== undefined) update.financialGoals = data.financialGoals;
  if (data.categoryBudgets !== undefined)
    update.categoryBudgets = data.categoryBudgets.map((cb) => ({
      category: cb.category,
      limit: round2(Number(cb.limit) || 0),
    }));

  if (data.plannedExpenses !== undefined)
    update.plannedExpenses = data.plannedExpenses
      .map((p) => ({ label: String(p.label).trim().slice(0, 60), amount: round2(Number(p.amount) || 0) }))
      .filter((p) => p.label && p.amount > 0);
  if (data.forecastIncludePayable !== undefined)
    update.forecastIncludePayable = !!data.forecastIncludePayable;
  if (data.forecastIncludeReceivable !== undefined)
    update.forecastIncludeReceivable = !!data.forecastIncludeReceivable;

  await User.updateOne({ clerkId: userId }, { $set: update });
  revalidatePath("/dashboard/budget");
  revalidatePath("/dashboard");
  return { success: true };
}
