/**
 * Bulk upload rules, kept free of database code so they can run in the browser
 * and be tested.
 *
 * A row in the file is matched to something already in the account by type and
 * amount, within a few days. Descriptions only break ties: a bank writes
 * "UPI/4123.." where the user typed "biryani".
 *
 * 1. Each entry can match only one row. Fifteen rows against ten entries leaves
 *    five to add, and two real ₹20 chais stay two.
 * 2. Every imported or left-out row is remembered by a key ("identity#n"), so
 *    the same file never brings it back.
 * 3. Imported records also carry that key under a unique database index, so a
 *    double click or two uploads at once can't write one twice.
 */
import { UNCATEGORIZED } from "@/lib/categories";
import type { CsvRow } from "./csv";

/** How many days apart two dates can be and still be the same payment. */
export const DATE_WINDOW_DAYS = 3;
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

  const category = v.category || UNCATEGORIZED;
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

/** What the user changed in a row while reviewing. */
export interface RowEdit {
  description?: string;
  category?: string;
  date?: string;
  amount?: number;
  isRecurring?: boolean;
}

export interface ExistingTx {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  type: string;
  amount: number;
  description: string;
  importKey?: string;
}

/**
 * new: not in the account. duplicate: same day. moved: same payment, another
 * date. check: can't tell which row is the new one. excluded: left out or
 * deleted after an earlier upload.
 */
export type MatchStatus = "new" | "duplicate" | "moved" | "check" | "excluded";

export interface MatchedRow {
  row: ImportRow;
  status: MatchStatus;
  /** Remembers this row if it is left out. */
  identity: string;
  /** Unique key to store if this row is added. */
  key: string;
  match?: ExistingTx;
}

const words = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));

function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / Math.min(x.size, y.size);
}

const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
const bucket = (type: string, amount: number, day: number) => `${type}|${Math.round(amount * 100)}|${day}`;

/**
 * Decides what each row is. `takenKeys` are keys held by transactions (including
 * ones outside `existing`); `remembered` are keys from earlier uploads.
 */
export function matchImport(
  rows: ImportRow[],
  existing: ExistingTx[],
  takenKeys: Set<string>,
  remembered: Set<string>
): MatchedRow[] {
  const seen = new Map<string, number>();
  const usedKeys = new Set(takenKeys);
  const out: MatchedRow[] = rows.map((row) => {
    const fp = fingerprint(row);
    const nth = seen.get(fp) ?? 0;
    seen.set(fp, nth + 1);
    return { row, status: "new", identity: `${fp}#${nth}`, key: "" };
  });

  const consumed = new Set<ExistingTx>();
  const settled = new Set<MatchedRow>();
  const settle = (m: MatchedRow, status: MatchStatus, tx?: ExistingTx) => {
    m.status = status;
    m.match = tx;
    settled.add(m);
    if (tx) consumed.add(tx);
  };

  // 1. Rows imported before, even if the entry was edited since.
  const byKey = new Map(existing.filter((t) => t.importKey).map((t) => [t.importKey!, t]));
  for (const m of out) if (takenKeys.has(m.identity)) settle(m, "duplicate", byKey.get(m.identity));

  // 2. Identical entries.
  const identical = new Map<string, ExistingTx[]>();
  for (const t of existing) {
    if (consumed.has(t)) continue;
    const fp = fingerprint(t);
    identical.set(fp, [...(identical.get(fp) ?? []), t]);
  }
  for (const m of out) {
    if (settled.has(m)) continue;
    const tx = identical.get(fingerprint(m.row))?.shift();
    if (tx) settle(m, "duplicate", tx);
  }

  // 3. Left out or deleted last time.
  for (const m of out) if (!settled.has(m) && remembered.has(m.identity)) settle(m, "excluded");

  // 4. Same type and amount within the window, closest first.
  const buckets = new Map<string, ExistingTx[]>();
  for (const t of existing) {
    if (consumed.has(t)) continue;
    const key = bucket(t.type, t.amount, dayNumber(t.date));
    const list = buckets.get(key);
    if (list) list.push(t);
    else buckets.set(key, [t]);
  }
  const pairs: { m: MatchedRow; t: ExistingTx; days: number; score: number }[] = [];
  for (const m of out) {
    if (settled.has(m)) continue;
    const day = dayNumber(m.row.date);
    for (let offset = -DATE_WINDOW_DAYS; offset <= DATE_WINDOW_DAYS; offset++) {
      for (const t of buckets.get(bucket(m.row.type, m.row.amount, day + offset)) ?? []) {
        pairs.push({ m, t, days: Math.abs(offset), score: similarity(m.row.description, t.description) });
      }
    }
  }
  pairs.sort((a, b) => a.days - b.days || b.score - a.score || a.m.row.line - b.m.row.line);

  const winners = new Map<ExistingTx, (typeof pairs)[number]>();
  for (const p of pairs) {
    if (settled.has(p.m) || consumed.has(p.t)) continue;
    settle(p.m, p.days === 0 ? "duplicate" : "moved", p.t);
    winners.set(p.t, p);
  }
  // A row left over that fits a taken entry just as well: either could be the new one.
  for (const p of pairs) {
    const won = winners.get(p.t);
    if (!won || won.m === p.m || p.days === 0 || p.days !== won.days || p.score !== won.score) continue;
    if (settled.has(p.m) && p.m.status !== "check") continue;
    p.m.status = "check";
    p.m.match = p.t;
    settled.add(p.m);
    won.m.status = "check";
  }

  for (const m of out) {
    const fp = fingerprint(m.row);
    let n = Number(m.identity.slice(m.identity.lastIndexOf("#") + 1));
    while (usedKeys.has(`${fp}#${n}`)) n++;
    m.key = `${fp}#${n}`;
    usedKeys.add(m.key);
  }
  return out;
}
