/** Bulk upload against the database. Server code only: it takes a user id. */
import type mongoose from "mongoose";
import Transaction from "@/lib/models/transaction";
import { createCategoryForUserId, getCategoriesForUserId } from "@/lib/categories-store";
import { CATEGORY_COLORS, findCategory } from "@/lib/categories";
import { istDateKey } from "@/lib/time";
import { parseCsv } from "@/lib/data/csv";
import {
  fingerprint,
  MAX_IMPORT_ROWS,
  parseImportRow,
  planImport,
  REQUIRED_HEADER,
  type ImportRow,
  type RowStatus,
} from "@/lib/data/import-rows";

export interface PreviewRow {
  line: number;
  status: RowStatus;
  date?: string;
  type?: string;
  amount?: number;
  category?: string;
  description?: string;
  error?: string;
}

export interface ImportPreview {
  rows: PreviewRow[];
  /** Categories in the file that don't exist yet. */
  newCategories: string[];
}

async function plan(userId: mongoose.Types.ObjectId, csv: string) {
  const { header, rows } = parseCsv(csv);
  if (header.includes("record_type")) {
    throw new ImportError("This is a backup file. Use Restore to load it.");
  }
  const missing = REQUIRED_HEADER.filter((h) => !header.includes(h));
  if (missing.length) {
    throw new ImportError(`Missing column: ${missing.join(", ")}. Download the sample to see the format.`);
  }
  if (!rows.length) throw new ImportError("The file has no rows.");
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new ImportError(`Upload at most ${MAX_IMPORT_ROWS} rows at a time.`);
  }

  const today = istDateKey();
  const valid: ImportRow[] = [];
  const invalid: PreviewRow[] = [];
  for (const raw of rows) {
    const parsed = parseImportRow(raw, today);
    if ("error" in parsed) invalid.push({ line: parsed.line, status: "error", error: parsed.error });
    else valid.push(parsed);
  }

  const existing = new Map<string, number>();
  const takenKeys = new Set<string>();
  if (valid.length) {
    const dates = valid.map((r) => r.date).sort();
    const [sameDays, imported] = await Promise.all([
      Transaction.find({
        userId,
        date: {
          $gte: new Date(`${dates[0]}T00:00:00+05:30`),
          $lte: new Date(`${dates[dates.length - 1]}T23:59:59.999+05:30`),
        },
      })
        .select("date type amount note")
        .lean(),
      // All of them, not only this date range: a record's date may have been edited.
      Transaction.find({ userId, importKey: { $type: "string" } }).select("importKey").lean(),
    ]);
    for (const t of sameDays) {
      const fp = fingerprint({ date: istDateKey(t.date), type: t.type, amount: t.amount, description: t.note ?? "" });
      existing.set(fp, (existing.get(fp) ?? 0) + 1);
    }
    for (const t of imported) takenKeys.add(t.importKey!);
  }

  return { planned: planImport(valid, existing, takenKeys), invalid };
}

/** A problem with the file itself, safe to show to the user. */
export class ImportError extends Error {}

export async function previewImport(userId: mongoose.Types.ObjectId, csv: string): Promise<ImportPreview> {
  const [{ planned, invalid }, categories] = await Promise.all([
    plan(userId, csv),
    getCategoriesForUserId(userId),
  ]);
  const newCategories = new Map<string, string>();
  for (const { row } of planned) {
    if (!findCategory(categories, row.category)) newCategories.set(row.category.toLowerCase(), row.category);
  }
  const rows: PreviewRow[] = [
    ...planned.map(({ row, status }) => ({
      line: row.line,
      status,
      date: row.date,
      type: row.type,
      amount: row.amount,
      category: row.category,
      description: row.description,
    })),
    ...invalid,
  ].sort((a, b) => a.line - b.line);
  return { rows, newCategories: [...newCategories.values()] };
}

/**
 * Imports the chosen lines. Everything is worked out again from the file, so a
 * stale preview can't put a duplicate in.
 */
export async function commitImport(userId: mongoose.Types.ObjectId, csv: string, lines: number[]) {
  const chosen = new Set(lines);
  const { planned } = await plan(userId, csv);
  const selected = planned.filter((p) => chosen.has(p.row.line));
  if (!selected.length) return { added: 0, skipped: 0 };

  let categories = await getCategoriesForUserId(userId);
  for (const { row } of selected) {
    if (findCategory(categories, row.category)) continue;
    const created = await createCategoryForUserId(userId, {
      label: row.category,
      icon: "Receipt",
      color: CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length],
      kind: row.type === "income" ? "income" : "expense",
    });
    if (created.success) categories = await getCategoriesForUserId(userId);
  }

  const docs = selected.map(({ row, key }) => ({
    userId,
    amount: row.amount,
    category: findCategory(categories, row.category)?.label ?? "Others",
    type: row.type,
    paymentMode: row.paymentMode,
    note: row.description,
    counterparty: row.counterparty || undefined,
    tags: row.tags,
    isRecurring: row.isRecurring,
    date: new Date(`${row.date}T00:00:00Z`),
    importKey: key,
  }));

  // The unique index must exist before relying on it.
  await Transaction.init();
  const added = await insertSkippingDuplicates(Transaction, docs);
  return { added, skipped: docs.length - added };
}

/** insertMany where rows rejected by a unique index are dropped, not fatal. */
export async function insertSkippingDuplicates<T>(
  model: mongoose.Model<T>,
  docs: object[]
): Promise<number> {
  try {
    await model.insertMany(docs, { ordered: false });
    return docs.length;
  } catch (error) {
    const e = error as { code?: number; writeErrors?: { code?: number; err?: { code?: number } }[] };
    const failures = e.writeErrors ?? [];
    const onlyDuplicates = failures.length
      ? failures.every((w) => (w.code ?? w.err?.code) === 11000)
      : e.code === 11000;
    if (!onlyDuplicates) throw error;
    return docs.length - Math.max(1, failures.length);
  }
}
