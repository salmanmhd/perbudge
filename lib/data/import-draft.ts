/**
 * The saved draft: an uploaded file that can be imported a month at a time, on
 * any day, from any device. Server code only: every function takes a user id.
 */
import mongoose from "mongoose";
import { ImportDraft, ImportDraftRow } from "@/lib/models/import";
import { checkRow, ImportError, insertSkippingDuplicates } from "@/lib/data/bulk-import";
import type { ImportRow, RowEdit } from "@/lib/data/import-rows";

const PAGE = 10_000;
const ACTIONS = ["add", "skip", "owed", "redate"];

export interface DraftRowData {
  row: ImportRow;
  edit?: RowEdit;
  action?: string;
  who?: string;
}

export interface DraftPage {
  draft: { id: string; fileName: string; errors: { line: number; error: string }[]; done: string[] } | null;
  rows: DraftRowData[];
  /** Pass back to get the next page; null when done. */
  next: number | null;
}

export interface RowChange {
  line: number;
  edit?: RowEdit;
  action?: string;
  who?: string;
}

async function ownDraft(userId: mongoose.Types.ObjectId, draftId: string) {
  if (!mongoose.Types.ObjectId.isValid(draftId) || !(await ImportDraft.exists({ _id: draftId, userId }))) {
    throw new ImportError("That saved file is gone. Upload it again.");
  }
  return new mongoose.Types.ObjectId(draftId);
}

export async function discard(userId: mongoose.Types.ObjectId) {
  await ImportDraftRow.deleteMany({ userId });
  await ImportDraft.deleteMany({ userId });
}

/** Starts a draft, replacing any earlier one. */
export async function createDraft(
  userId: mongoose.Types.ObjectId,
  fileName: string,
  errors: { line: number; error: string }[]
): Promise<string> {
  await ImportDraftRow.init();
  await discard(userId);
  const draft = await ImportDraft.create({
    userId,
    fileName: fileName.slice(0, 120) || "upload",
    errors_: errors.slice(0, 200).map((e) => ({ line: Number(e.line), error: String(e.error).slice(0, 200) })),
  });
  return String(draft._id);
}

export async function addDraftRows(userId: mongoose.Types.ObjectId, draftId: string, rows: ImportRow[]) {
  const id = await ownDraft(userId, draftId);
  await insertSkippingDuplicates(
    ImportDraftRow,
    rows.map((r) => {
      const row = checkRow(r);
      return { userId, draftId: id, line: row.line, row };
    })
  );
}

export async function markReady(userId: mongoose.Types.ObjectId, draftId: string) {
  const id = await ownDraft(userId, draftId);
  await ImportDraft.updateOne({ _id: id }, { ready: true });
}

/** The saved file, a page of rows at a time, in file order. */
export async function loadDraft(userId: mongoose.Types.ObjectId, after = 0): Promise<DraftPage> {
  const draft = await ImportDraft.findOne({ userId, ready: true }).lean();
  if (!draft) return { draft: null, rows: [], next: null };
  const docs = await ImportDraftRow.find({ draftId: draft._id, line: { $gt: after } })
    .sort({ line: 1 })
    .limit(PAGE)
    .lean();
  return {
    draft: {
      id: String(draft._id),
      fileName: draft.fileName,
      errors: draft.errors_.map((e) => ({ line: e.line, error: e.error })),
      done: [...draft.done],
    },
    rows: docs.map((d) => ({ row: d.row, edit: d.edit, action: d.action, who: d.who })),
    next: docs.length === PAGE ? docs[docs.length - 1].line : null,
  };
}

function cleanEdit(edit: RowEdit): RowEdit {
  const out: RowEdit = {};
  if (typeof edit.description === "string") out.description = edit.description.slice(0, 120);
  if (typeof edit.category === "string") out.category = edit.category.slice(0, 30);
  if (typeof edit.date === "string") out.date = edit.date.slice(0, 10);
  if (typeof edit.amount === "number" && edit.amount > 0) out.amount = edit.amount;
  if (typeof edit.isRecurring === "boolean") out.isRecurring = edit.isRecurring;
  return out;
}

export async function saveChanges(userId: mongoose.Types.ObjectId, draftId: string, changes: RowChange[]) {
  const id = await ownDraft(userId, draftId);
  if (!changes.length) return;
  await ImportDraftRow.bulkWrite(
    changes.map((c) => ({
      updateOne: {
        filter: { draftId: id, line: Number(c.line) },
        update: {
          $set: {
            ...(c.edit ? { edit: cleanEdit(c.edit) } : {}),
            ...(c.action && ACTIONS.includes(c.action) ? { action: c.action } : {}),
            ...(typeof c.who === "string" ? { who: c.who.slice(0, 80) } : {}),
          },
        },
      },
    })),
    { ordered: false }
  );
}

export async function markMonthDone(userId: mongoose.Types.ObjectId, draftId: string, month: string) {
  const id = await ownDraft(userId, draftId);
  if (!/^\d{4}-\d{2}$/.test(month)) throw new ImportError("Unknown month.");
  await ImportDraft.updateOne({ _id: id }, { $addToSet: { done: month } });
}
