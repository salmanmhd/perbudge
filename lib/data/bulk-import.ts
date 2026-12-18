/**
 * Bulk upload against the database. Server code only: every function takes a
 * user id. The browser reads the file and matches it (lib/data/import-rows),
 * then sends what to do in batches, so a file can be any size.
 */
import mongoose from "mongoose";
import Transaction from "@/lib/models/transaction";
import Ledger from "@/lib/models/ledger";
import { ImportBatch, ImportDraft, ImportKey, type IImportKey } from "@/lib/models/import";
import { createCategoryForUserId, getCategoriesForUserId } from "@/lib/categories-store";
import { CATEGORY_COLORS, findCategory, UNCATEGORIZED } from "@/lib/categories";
import { istDateKey } from "@/lib/time";
import {
  fingerprint,
  parseDate,
  parseImportRow,
  type ExistingTx,
  type ImportRow,
} from "@/lib/data/import-rows";

/** A problem with the upload itself, safe to show to the user. */
export class ImportError extends Error {}

/** Most items one request may carry. */
export const MAX_BATCH = 2000;
const PAGE = 10_000;

export interface ContextPage {
  entries: ExistingTx[];
  takenKeys: string[];
  remembered: string[];
  /** Pass back to get the next page; null when done. */
  next: { stage: "entries" | "taken" | "remembered"; after?: string } | null;
}

type Cursor = NonNullable<ContextPage["next"]>;

/** What the browser needs to match a file dated `from`..`to`, a page at a time. */
export async function importContext(
  userId: mongoose.Types.ObjectId,
  from: string,
  to: string,
  cursor: Cursor = { stage: "entries" }
): Promise<ContextPage> {
  const page: ContextPage = { entries: [], takenKeys: [], remembered: [], next: null };
  const after = cursor.after ? { _id: { $gt: new mongoose.Types.ObjectId(cursor.after) } } : {};
  const nextOf = (docs: { _id: unknown }[], then: Cursor["stage"] | null): ContextPage["next"] =>
    docs.length === PAGE
      ? { stage: cursor.stage, after: String(docs[docs.length - 1]._id) }
      : then && { stage: then };

  if (cursor.stage === "entries") {
    const docs = await Transaction.find({
      userId,
      date: { $gte: new Date(`${from}T00:00:00+05:30`), $lte: new Date(`${to}T23:59:59.999+05:30`) },
      ...after,
    })
      .sort({ _id: 1 })
      .limit(PAGE)
      .select("date type amount note importKey")
      .lean();
    page.entries = docs.map((t) => ({
      id: String(t._id),
      date: istDateKey(t.date),
      type: t.type,
      amount: t.amount,
      description: t.note ?? "",
      importKey: t.importKey,
    }));
    page.next = nextOf(docs, "taken");
  } else if (cursor.stage === "taken") {
    // All of them, not only this date range: a record's date may have been edited.
    const docs = await Transaction.find({ userId, importKey: { $type: "string" }, ...after })
      .sort({ _id: 1 })
      .limit(PAGE)
      .select("importKey")
      .lean();
    page.takenKeys = docs.map((t) => t.importKey!);
    page.next = nextOf(docs, "remembered");
  } else {
    const docs = await ImportKey.find({ userId, ...after })
      .sort({ _id: 1 })
      .limit(PAGE)
      .select("key")
      .lean();
    page.remembered = docs.map((k) => k.key);
    page.next = nextOf(docs, null);
  }
  return page;
}

export async function startBatch(
  userId: mongoose.Types.ObjectId,
  fileName: string,
  source?: { draftId: string; month: string }
): Promise<string> {
  // The unique indexes must exist before relying on them.
  await Promise.all([Transaction.init(), ImportKey.init()]);
  const batch = await ImportBatch.create({
    userId,
    fileName: fileName.slice(0, 120) || "upload",
    ...(source && mongoose.Types.ObjectId.isValid(source.draftId) && /^\d{4}-\d{2}$/.test(source.month)
      ? { draftId: source.draftId, month: source.month }
      : {}),
  });
  return String(batch._id);
}

async function ownBatch(userId: mongoose.Types.ObjectId, batchId: string) {
  if (!mongoose.Types.ObjectId.isValid(batchId)) throw new ImportError("Upload not found.");
  const batch = await ImportBatch.findOne({ _id: batchId, userId }).select("_id");
  if (!batch) throw new ImportError("Upload not found.");
  return batch._id;
}

/** A row as sent back by the browser. */
export interface RowItem {
  row: ImportRow;
  key: string;
  /** The file's own values, when the user edited the row. The key comes from these. */
  original?: ImportRow;
}

/** Checked again on the server: never trust the client. */
export function checkRow(row: ImportRow, today = istDateKey()): ImportRow {
  const parsed = parseImportRow(
    {
      line: Number(row.line),
      values: {
        date: String(row.date),
        type: String(row.type),
        amount: String(row.amount),
        category: String(row.category),
        description: String(row.description),
        payment_mode: String(row.paymentMode),
        counterparty: String(row.counterparty ?? ""),
        tags: (row.tags ?? []).join(";"),
        recurring: row.isRecurring ? "yes" : "no",
      },
    },
    today
  );
  if ("error" in parsed) throw new ImportError(`Line ${parsed.line}: ${parsed.error}`);
  return parsed;
}

function checkItems(items: RowItem[]): RowItem[] {
  const today = istDateKey();
  return items.map(({ row, key, original }) => {
    const parsed = checkRow(row, today);
    const source = original ? checkRow(original, today) : parsed;
    if (!String(key).startsWith(`${fingerprint(source)}#`)) {
      throw new ImportError(`Line ${parsed.line} changed. Upload the file again.`);
    }
    return { row: parsed, key: String(key) };
  });
}

async function remember(
  userId: mongoose.Types.ObjectId,
  batchId: mongoose.Types.ObjectId,
  keys: string[],
  state: IImportKey["state"]
) {
  if (!keys.length) return;
  await ImportKey.bulkWrite(
    keys.map((key) => ({
      updateOne: { filter: { userId, key }, update: { $set: { batchId, state } }, upsert: true },
    })),
    { ordered: false }
  );
}

export async function addRows(userId: mongoose.Types.ObjectId, batchId: string, items: RowItem[]) {
  const batch = await ownBatch(userId, batchId);
  const rows = checkItems(items);

  let categories = await getCategoriesForUserId(userId);
  for (const { row } of rows) {
    if (findCategory(categories, row.category)) continue;
    const unset = row.category.toLowerCase() === UNCATEGORIZED.toLowerCase();
    const created = await createCategoryForUserId(userId, {
      label: unset ? UNCATEGORIZED : row.category,
      icon: unset ? "CircleDashed" : "Receipt",
      color: unset ? "oklch(0.65 0.01 250)" : CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length],
      kind: unset ? "both" : row.type === "income" ? "income" : "expense",
    });
    if (created.success) categories = await getCategoriesForUserId(userId);
  }

  const added = await insertSkippingDuplicates(
    Transaction,
    rows.map(({ row, key }) => ({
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
      importBatchId: batch,
    }))
  );
  await remember(userId, batch, rows.map((r) => r.key), "imported");
  // For the coverage view: what was handed over and what was already there.
  await ImportBatch.updateOne({ _id: batch }, { $inc: { read: rows.length, skipped: Math.max(0, rows.length - added) } });
  return { added };
}

export async function excludeRows(userId: mongoose.Types.ObjectId, batchId: string, keys: string[]) {
  const batch = await ownBatch(userId, batchId);
  await remember(userId, batch, keys.map((k) => String(k).slice(0, 300)), "excluded");
  await ImportBatch.updateOne({ _id: batch }, { $inc: { excluded: keys.length } });
}

/** Friends' money: recorded under Money Owed instead of as spending. */
export async function addOwed(userId: mongoose.Types.ObjectId, batchId: string, name: string, items: RowItem[]) {
  const batch = await ownBatch(userId, batchId);
  const who = name.trim().slice(0, 80);
  if (!who) throw new ImportError("Enter who the money is with.");
  const rows = checkItems(items);

  const done = new Set(
    (await ImportKey.find({ userId, state: "owed", key: { $in: rows.map((r) => r.key) } }).select("key").lean()).map(
      (k) => k.key
    )
  );
  const fresh = rows.filter((r) => !done.has(r.key));
  if (fresh.length) {
    await Ledger.insertMany(
      fresh.map(({ row }) => ({
        userId,
        kind: "personal",
        // Money that left my account is owed to me.
        direction: row.type === "income" ? "payable" : "receivable",
        counterpartyName: who,
        amount: row.amount,
        description: row.description,
        date: new Date(`${row.date}T00:00:00Z`),
        importBatchId: batch,
      }))
    );
    await remember(userId, batch, fresh.map((r) => r.key), "owed");
  }
  return { added: fresh.length };
}

/** "Use the file's date" for entries already in the account. */
export async function redateEntries(
  userId: mongoose.Types.ObjectId,
  batchId: string,
  changes: { id: string; date: string; key: string }[]
) {
  const batch = await ownBatch(userId, batchId);
  const valid = changes.filter((c) => mongoose.Types.ObjectId.isValid(c.id) && parseDate(String(c.date)));
  const current = await Transaction.find({ userId, _id: { $in: valid.map((c) => c.id) } })
    .select("date importKey")
    .lean();
  const byId = new Map(current.map((t) => [String(t._id), t]));
  const found = valid.filter((c) => byId.has(c.id));
  if (!found.length) return { changed: 0 };

  // Saved first, so a failure half way can still be undone.
  await ImportBatch.updateOne(
    { _id: batch },
    {
      $push: {
        redated: {
          $each: found.map((c) => ({ txId: c.id, oldDate: byId.get(c.id)!.date, setKey: !byId.get(c.id)!.importKey })),
        },
      },
    }
  );
  await Transaction.bulkWrite(
    found.map((c) => ({
      updateOne: {
        filter: { _id: c.id, userId },
        update: {
          $set: {
            date: new Date(`${parseDate(c.date)}T00:00:00Z`),
            ...(byId.get(c.id)!.importKey ? {} : { importKey: String(c.key).slice(0, 300) }),
          },
        },
      },
    })),
    { ordered: false }
  );
  await remember(userId, batch, found.map((c) => String(c.key).slice(0, 300)), "matched");
  return { changed: found.length };
}

export interface BatchSummary {
  id: string;
  fileName: string;
  createdAt: string;
  added: number;
  owed: number;
  redated: number;
  /** Date span of the added transactions, for linking to the list. */
  from?: string;
  to?: string;
}

export async function listBatches(userId: mongoose.Types.ObjectId): Promise<BatchSummary[]> {
  const batches = await ImportBatch.find({ userId }).sort({ createdAt: -1 }).limit(30).lean();
  const ids = batches.map((b) => b._id);
  const [spans, owed] = await Promise.all([
    Transaction.aggregate<{ _id: mongoose.Types.ObjectId; n: number; from: Date; to: Date }>([
      { $match: { userId, importBatchId: { $in: ids } } },
      { $group: { _id: "$importBatchId", n: { $sum: 1 }, from: { $min: "$date" }, to: { $max: "$date" } } },
    ]),
    Ledger.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([
      { $match: { userId, importBatchId: { $in: ids } } },
      { $group: { _id: "$importBatchId", n: { $sum: 1 } } },
    ]),
  ]);
  return batches.map((b) => {
    const span = spans.find((s) => String(s._id) === String(b._id));
    return {
      id: String(b._id),
      fileName: b.fileName,
      createdAt: b.createdAt.toISOString(),
      added: span?.n ?? 0,
      owed: owed.find((o) => String(o._id) === String(b._id))?.n ?? 0,
      redated: b.redated.length,
      from: span && istDateKey(span.from),
      to: span && istDateKey(span.to),
    };
  });
}

/** Removes what an upload added and forgets its rows. Settled dues are kept. */
export async function undoBatch(userId: mongoose.Types.ObjectId, batchId: string) {
  const id = await ownBatch(userId, batchId);
  const batch = await ImportBatch.findById(id).lean();
  const { deletedCount } = await Transaction.deleteMany({ userId, importBatchId: id });
  await Ledger.deleteMany({ userId, importBatchId: id, settledAmount: 0 });
  if (batch?.redated.length) {
    await Transaction.bulkWrite(
      batch.redated.map((r) => ({
        updateOne: {
          filter: { _id: r.txId, userId },
          update: { $set: { date: r.oldDate }, ...(r.setKey ? { $unset: { importKey: 1 } } : {}) },
        },
      })),
      { ordered: false }
    );
  }
  await ImportKey.deleteMany({ userId, batchId: id });
  if (batch?.draftId && batch.month) {
    await ImportDraft.updateOne({ _id: batch.draftId, userId }, { $pull: { done: batch.month } });
  }
  await ImportBatch.deleteOne({ _id: id });
  return { removed: deletedCount };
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
