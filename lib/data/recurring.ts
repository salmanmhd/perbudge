/**
 * Spotting payments that repeat. Amount alone means nothing (many things cost
 * ₹10), so a payment is the same one only when the payee matches too.
 */
import type { ImportRow } from "@/lib/data/import-rows";

/** Below this, repeats are usually everyday buys (milk, chai), not commitments. */
const MIN_SUGGESTED = 100;

/** "62995-2@ybl" and "62995-2@axl" are one person paid through two apps. */
export const payeeOf = (row: Pick<ImportRow, "counterparty" | "description">) =>
  (row.counterparty || row.description).toLowerCase().replace(/@[a-z]+$/, "").replace(/\s+/g, " ").trim();

export const recurringKey = (row: ImportRow) => `${row.type}|${Math.round(row.amount * 100)}|${payeeOf(row)}`;

export interface RepeatGroup {
  key: string;
  amount: number;
  payee: string;
  indexes: number[];
  months: number;
}

/** Same payee and amount in three or more months, never twice in one month. */
export function monthlyPayments(rows: ImportRow[]): RepeatGroup[] {
  const groups = new Map<string, number[]>();
  rows.forEach((row, i) => {
    const key = recurringKey(row);
    const list = groups.get(key);
    if (list) list.push(i);
    else groups.set(key, [i]);
  });

  const out: RepeatGroup[] = [];
  for (const [key, indexes] of groups) {
    const first = rows[indexes[0]];
    const months = new Set(indexes.map((i) => rows[i].date.slice(0, 7))).size;
    if (months < 3 || months !== indexes.length || first.amount < MIN_SUGGESTED) continue;
    out.push({ key, amount: first.amount, payee: first.counterparty || first.description, indexes, months });
  }
  return out.sort((a, b) => b.months - a.months || b.amount - a.amount);
}
