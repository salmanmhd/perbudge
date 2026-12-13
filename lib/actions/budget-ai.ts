"use server";

import { getBudgetPlan } from "@/lib/actions/budget";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { cachedAi } from "@/lib/ai/cache";
import { formatINR } from "@/lib/finance";
import { generateJson } from "@/lib/ai/client";
import { COACH_SYSTEM, dataBlock } from "@/lib/ai/prompts";
import { FINDINGS_SCHEMA, readFindings, type Finding, type Level } from "@/lib/ai/findings";

export type CoachTone = Level;
export type BudgetTip = Omit<Finding, "level"> & { tone: CoachTone };

export interface BudgetCoaching {
  success: boolean;
  /** Headline: is the user on pace to stay within income this month? */
  onTrack: boolean | null;
  tips: BudgetTip[];
  error?: string;
}

/**
 * Budget-specific coaching. Unlike the general insights, this is laser-focused
 * on the current month: pace vs. limits, which categories are about to blow the
 * budget, and concrete moves to finish the month within plan.
 */
export async function getBudgetCoaching(fresh = false): Promise<BudgetCoaching> {
  const plan = await getBudgetPlan();

  if (plan.monthlyIncome <= 0) {
    return {
      success: true,
      onTrack: null,
      tips: [],
      error: "Set your monthly income to get budget coaching.",
    };
  }

  const daysLeft = plan.daysInMonth - plan.daysElapsed;
  // EMIs are a fixed outflow tracked on the Loans page, on top of logged spend.
  const projectedOutflow = plan.projectedMonthEndSpend + plan.monthlyEmiTotal;
  const projectedSavings = plan.monthlyIncome - projectedOutflow;
  const onTrack = projectedOutflow <= plan.monthlyIncome;

  // Build a tight, numeric brief for the model.
  const lines: string[] = [];
  lines.push(`Monthly take-home income: ${formatINR(plan.monthlyIncome)}.`);
  lines.push(`Savings target: ${plan.savingsTargetPct}% of income.`);
  lines.push(
    `Day ${plan.daysElapsed} of ${plan.daysInMonth} (${daysLeft} days left).`
  );
  lines.push(`Spent so far this month: ${formatINR(plan.totalSpent)}.`);
  lines.push(
    `At the current daily pace, projected month-end spend: ${formatINR(
      plan.projectedMonthEndSpend
    )}, so projected savings after EMIs: ${formatINR(projectedSavings)}.`
  );
  lines.push(`Monthly EMIs: ${formatINR(plan.monthlyEmiTotal)}.`);
  lines.push(
    `Safe to spend for the rest of the month (after EMIs and savings target): ${formatINR(plan.safeToSpendLeft)}.`
  );
  lines.push("");
  lines.push("50/30/20 buckets (spent / target this month):");
  for (const b of plan.buckets) {
    const val = b.bucket === "savings" ? projectedSavings : b.spent;
    lines.push(
      `- ${b.bucket}: ${formatINR(Math.max(0, val))} / ${formatINR(b.targetAmount)}`
    );
  }
  if (plan.categoryBudgets.length) {
    lines.push("");
    lines.push("Category limits (spent / limit):");
    for (const cb of plan.categoryBudgets) {
      const pct = cb.limit > 0 ? Math.round((cb.spent / cb.limit) * 100) : 0;
      lines.push(`- ${cb.category}: ${formatINR(cb.spent)} / ${formatINR(cb.limit)} (${pct}%)`);
    }
  } else {
    lines.push("");
    lines.push("No per-category limits set yet.");
  }
  if (plan.financialGoals) {
    lines.push("");
    lines.push(`Their goals: ${plan.financialGoals}`);
  }

  try {
    const userId = await ensureUserInDb();
    if (!userId) return { success: false, onTrack, tips: [], error: "Please sign in again." };

    const input = dataBlock(lines.join("\n"));
    const result = await cachedAi(
      userId,
      "coach",
      COACH_SYSTEM + input,
      () =>
        generateJson(input, {
          system: COACH_SYSTEM,
          schema: FINDINGS_SCHEMA,
          read: readFindings,
          fallbackError: "Could not generate coaching right now.",
        }),
      fresh
    );
    if (!result.success) return { success: false, onTrack, tips: [], error: result.error };
    const tips = result.data.map(({ level, ...tip }) => ({ ...tip, tone: level }));
    return { success: true, onTrack, tips };
  } catch (error) {
    console.error("getBudgetCoaching error:", error);
    return { success: false, onTrack, tips: [], error: "Could not generate coaching right now." };
  }
}
