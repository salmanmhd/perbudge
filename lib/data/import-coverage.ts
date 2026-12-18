/**
 * Which months have records, and where they came from. Answers "is this month
 * done?" without having to count rows: imported from a file (with what was read,
 * skipped as already there, and left out), still being reviewed, entered by
 * hand or Telegram, or empty.
 *
 * Not a "use server" module: it takes a userId, so it must not be client-callable.
 */
import type mongoose from "mongoose";
import Transaction from "@/lib/models/transaction";
import { ImportBatch, ImportDraft, ImportDraftRow } from "@/lib/models/import";
import { IST_TIMEZONE, istDateKey } from "@/lib/time";

export type CoverageStatus = "imported" | "in_review" | "entered" | "missing";

export interface MonthCoverage {
  month: string;
  status: CoverageStatus;
  transactions: number;
  /** Of those, how many an upload added. The rest were entered one by one. */
  imported: number;
  /** From the upload(s) of this month: rows read, already there, left out by choice. */
  read: number;
  skipped: number;
  excluded: number;
  fileName?: string;
  /** Rows of the file still open for this month. */
  toReview: number;
}

const MAX_MONTHS = 36;

export async function importCoverage(userId: mongoose.Types.ObjectId): Promise<MonthCoverage[]> {
  const [txByMonth, batches, draft] = await Promise.all([
    Transaction.aggregate<{ _id: string; n: number; imported: number }>([
      { $match: { userId, type: { $in: ["income", "expense", "transfer"] } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m", date: "$date", timezone: IST_TIMEZONE } },
          n: { $sum: 1 },
          imported: { $sum: { $cond: [{ $ifNull: ["$importBatchId", false] }, 1, 0] } },
        },
      },
    ]),
    ImportBatch.find({ userId, month: { $exists: true } }).sort({ createdAt: 1 }).lean(),
    ImportDraft.findOne({ userId }).lean(),
  ]);

  const draftRows = draft
    ? await ImportDraftRow.aggregate<{ _id: string; n: number; left: number }>([
        { $match: { draftId: draft._id } },
        {
          $group: {
            _id: { $substrBytes: ["$row.date", 0, 7] },
            n: { $sum: 1 },
            left: { $sum: { $cond: [{ $ifNull: ["$action", false] }, 0, 1] } },
          },
        },
      ])
    : [];

  const tx = new Map(txByMonth.map((m) => [m._id, m]));
  const inDraft = new Map(draftRows.map((m) => [m._id, m]));
  const uploads = new Map<string, { read: number; skipped: number; excluded: number; fileName: string }>();
  for (const b of batches) {
    const cur = uploads.get(b.month!) ?? { read: 0, skipped: 0, excluded: 0, fileName: b.fileName };
    cur.read += b.read ?? 0;
    cur.skipped += b.skipped ?? 0;
    cur.excluded += b.excluded ?? 0;
    cur.fileName = b.fileName;
    uploads.set(b.month!, cur);
  }

  const known = [...tx.keys(), ...inDraft.keys(), ...uploads.keys()].filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  if (!known.length) return [];
  const current = istDateKey().slice(0, 7);
  const months: string[] = [];
  let [y, m] = known[0].split("-").map(Number);
  while (`${y}-${String(m).padStart(2, "0")}` <= current) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }

  const done = new Set(draft?.done ?? []);
  return months
    .slice(-MAX_MONTHS)
    .reverse()
    .map((month): MonthCoverage => {
      const t = tx.get(month);
      const up = uploads.get(month);
      const d = inDraft.get(month);
      const reviewing = Boolean(d && d.n > 0 && !done.has(month));
      return {
        month,
        status: reviewing ? "in_review" : up ? "imported" : t?.n ? "entered" : "missing",
        transactions: t?.n ?? 0,
        imported: t?.imported ?? 0,
        read: up?.read ?? 0,
        skipped: up?.skipped ?? 0,
        excluded: up?.excluded ?? 0,
        fileName: up?.fileName,
        toReview: reviewing ? (d?.left ?? 0) : 0,
      };
    });
}
