/**
 * Bulk upload rules, kept free of database code so they can be tested.
 *
 * How duplicates are prevented:
 * 1. A transaction is identified by its day, type, amount and description.
 *    Category and payment mode are left out, so re-categorising something in the
 *    app doesn't make the same file import it again.
 * 2. Matching is by count. Two ₹20 chais on one day are both real: if the file
 *    has two and the account already has one, only one is added.
 * 3. Every imported record gets a key ("identity#n") under a unique database
 *    index, so a double click or two uploads at once still can't write it twice.
 */
import type { CsvRow } from "./csv";

export const MAX_IMPORT_ROWS = 5000;
export const IMPORT_HEADER = [
  "date",
  "type",
  "amount",
  "category",
  "description",
  "payment_mode",
  "counterparty",
  "tags",
  "recurring",
] as const;
export const REQUIRED_HEADER = ["date", "amount", "description"];

export type TxType = "expense" | "income" | "transfer";

export interface ImportRow {
  line: number;
  /** YYYY-MM-DD */
  date: string;
  type: TxType;
  amount: number;
  category: string;
  description: string;
  paymentMode: "cash" | "credit_card";
  counterparty: string;
  tags: string[];
  isRecurring: boolean;
}

export type RowStatus = "new" | "repeat" | "duplicate" | "error";

/** Accepts YYYY-MM-DD and the day-first forms Excel writes in India. */
export function parseDate(raw: string): string | null {
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const [y, m, d] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : dmy
      ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])]
      : [0, 0, 0];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (y < 1970 || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

export function parseImportRow(row: CsvRow, today: string): ImportRow | { line: number; error: string } {
  const v = row.values;
  const fail = (error: string) => ({ line: row.line, error });

  const date = parseDate(v.date ?? "");
  if (!date) return fail("Date must be YYYY-MM-DD or DD/MM/YYYY");
  if (date > today) return fail("Date is in the future");

  const amountText = (v.amount ?? "").replace(/[₹,\s]/g, "");
  const amount = /^\d+(\.\d+)?$/.test(amountText) ? Math.round(Number(amountText) * 100) / 100 : 0;
  if (!(amount > 0 && amount < 1e10)) return fail("Amount must be a number above 0");

  const description = (v.description ?? "").slice(0, 120);
  if (!description) return fail("Description is required");

  const type = (v.type || "expense").toLowerCase();
  if (type !== "expense" && type !== "income" && type !== "transfer") {
    return fail("Type must be expense, income or transfer");
  }

  const category = v.category || "Others";
  if (category.length > 30) return fail("Category must be 30 characters or fewer");

  return {
    line: row.line,
    date,
    type,
    amount,
    category,
    description,
    paymentMode: /^(credit[ _-]?card|cc)$/i.test(v.payment_mode ?? "") ? "credit_card" : "cash",
    counterparty: (v.counterparty ?? "").slice(0, 80),
    tags: (v.tags ?? "").split(/[;|]/).map((t) => t.trim()).filter(Boolean).slice(0, 10),
    isRecurring: /^(true|yes|y|1)$/i.test(v.recurring ?? ""),
  };
}

export function fingerprint(t: { date: string; type: string; amount: number; description: string }): string {
  const description = t.description.toLowerCase().replace(/\s+/g, " ").trim();
  return `${t.date}|${t.type}|${Math.round(t.amount * 100)}|${description}`;
}

export interface PlannedRow {
  row: ImportRow;
  status: Exclude<RowStatus, "error">;
  /** Unique key to store if this row is imported. */
  key: string;
}

/**
 * Decides what each row is. `existing` counts stored transactions per
 * fingerprint; `takenKeys` are keys already used by earlier imports, which also
 * covers records that were imported and then edited.
 */
export function planImport(
  rows: ImportRow[],
  existing: Map<string, number>,
  takenKeys: Set<string>
): PlannedRow[] {
  const seen = new Map<string, number>();
  const used = new Set(takenKeys);
  return rows.map((row) => {
    const fp = fingerprint(row);
    const nth = seen.get(fp) ?? 0;
    seen.set(fp, nth + 1);

    const duplicate = nth < (existing.get(fp) ?? 0) || takenKeys.has(`${fp}#${nth}`);
    // A duplicate the user insists on importing still needs a key of its own.
    let n = nth;
    while (used.has(`${fp}#${n}`)) n++;
    const key = `${fp}#${n}`;
    used.add(key);

    return { row, key, status: duplicate ? "duplicate" : nth > 0 ? "repeat" : "new" };
  });
}
