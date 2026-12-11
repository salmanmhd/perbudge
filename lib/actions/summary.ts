"use server";

import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { computePeriodSummary, type PeriodSummary } from "@/lib/period-summary";

export async function getPeriodSummary(
  fromStr: string,
  toStr: string,
  hide: string[] = []
): Promise<PeriodSummary | null> {
  const userId = await ensureUserInDb();
  if (!userId) return null;
  return computePeriodSummary(userId, fromStr, toStr, hide);
}
