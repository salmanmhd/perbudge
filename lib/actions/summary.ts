"use server";

import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { computePeriodSummary, type PeriodSummary } from "@/lib/period-summary";
import Transaction from "@/lib/models/transaction";
import { istDateKey } from "@/lib/time";

/** The days that "All time" covers: the first record to today, or later if one is dated ahead. */
export async function getRecordRange(): Promise<{ from: string; to: string }> {
  const today = istDateKey();
  const userId = await ensureUserInDb();
  if (!userId) return { from: today, to: today };
  const [first, last] = await Promise.all(
    ([1, -1] as const).map((order) => Transaction.findOne({ userId }).sort({ date: order }).select("date").lean())
  );
  const from = first ? istDateKey(first.date) : today;
  const latest = last ? istDateKey(last.date) : today;
  return { from: from < today ? from : today, to: latest > today ? latest : today };
}

export async function getPeriodSummary(
  fromStr: string,
  toStr: string,
  hide: string[] = []
): Promise<PeriodSummary | null> {
  const userId = await ensureUserInDb();
  if (!userId) return null;
  return computePeriodSummary(userId, fromStr, toStr, hide);
}
