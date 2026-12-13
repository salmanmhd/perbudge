"use server";

import { revalidatePath } from "next/cache";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import * as bulk from "@/lib/data/bulk-import";
import * as drafts from "@/lib/data/import-draft";
import { restoreBackup } from "@/lib/data/backup";
import { parseDate, type ImportRow } from "@/lib/data/import-rows";

/** Matches the server action body limit in next.config.ts, with headroom. */
const MAX_CHARS = 4_000_000;

type UserId = NonNullable<Awaited<ReturnType<typeof ensureUserInDb>>>;

async function withUser<T>(work: (userId: UserId) => Promise<T>) {
  try {
    const userId = await ensureUserInDb();
    if (!userId) return { success: false as const, error: "Please sign in again." };
    return { success: true as const, data: await work(userId) };
  } catch (error) {
    if (error instanceof bulk.ImportError) return { success: false as const, error: error.message };
    console.error("Data import error:", error);
    return { success: false as const, error: "Something went wrong. Please try again." };
  }
}

const withFile = <T>(csv: string, work: (userId: UserId) => Promise<T>) =>
  withUser(async (userId) => {
    if (typeof csv !== "string" || csv.length > MAX_CHARS) {
      throw new bulk.ImportError("The file is too large (4 MB at most).");
    }
    return work(userId);
  });

function checkSize(list: unknown[]) {
  if (!Array.isArray(list) || list.length > bulk.MAX_BATCH) throw new bulk.ImportError("Too many rows in one request.");
}

export async function getImportContext(
  from: string,
  to: string,
  cursor?: NonNullable<bulk.ContextPage["next"]>
) {
  return withUser((userId) => {
    const a = parseDate(String(from));
    const b = parseDate(String(to));
    if (!a || !b) throw new bulk.ImportError("Invalid dates in the file.");
    return bulk.importContext(userId, a, b, cursor);
  });
}

export async function startImport(fileName: string, source?: { draftId: string; month: string }) {
  return withUser((userId) => bulk.startBatch(userId, String(fileName), source));
}

export async function saveDraft(fileName: string, errors: { line: number; error: string }[]) {
  return withUser((userId) => drafts.createDraft(userId, String(fileName), errors));
}

export async function addToDraft(draftId: string, rows: ImportRow[]) {
  return withUser((userId) => {
    checkSize(rows);
    return drafts.addDraftRows(userId, String(draftId), rows);
  });
}

export async function completeDraft(draftId: string) {
  return withUser((userId) => drafts.markReady(userId, String(draftId)));
}

export async function getDraft(after?: number) {
  return withUser((userId) => drafts.loadDraft(userId, Number(after) || 0));
}

export async function saveDraftChanges(draftId: string, changes: drafts.RowChange[]) {
  return withUser((userId) => {
    checkSize(changes);
    return drafts.saveChanges(userId, String(draftId), changes);
  });
}

export async function markDraftMonth(draftId: string, month: string) {
  return withUser((userId) => drafts.markMonthDone(userId, String(draftId), String(month)));
}

export async function discardDraft() {
  return withUser((userId) => drafts.discard(userId));
}

export async function importRows(batchId: string, items: bulk.RowItem[]) {
  return withUser((userId) => {
    checkSize(items);
    return bulk.addRows(userId, String(batchId), items);
  });
}

export async function importExcluded(batchId: string, keys: string[]) {
  return withUser((userId) => {
    checkSize(keys);
    return bulk.excludeRows(userId, String(batchId), keys);
  });
}

export async function importOwed(batchId: string, name: string, items: bulk.RowItem[]) {
  return withUser((userId) => {
    checkSize(items);
    return bulk.addOwed(userId, String(batchId), String(name), items);
  });
}

export async function importRedate(batchId: string, changes: { id: string; date: string; key: string }[]) {
  return withUser((userId) => {
    checkSize(changes);
    return bulk.redateEntries(userId, String(batchId), changes);
  });
}

/** Called once after the last batch, so pages refresh only then. */
export async function finishImport() {
  revalidatePath("/dashboard", "layout");
}

export async function undoImport(batchId: string) {
  const result = await withUser((userId) => bulk.undoBatch(userId, String(batchId)));
  if (result.success) revalidatePath("/dashboard", "layout");
  return result;
}

export async function previewRestore(csv: string) {
  return withFile(csv, (userId) => restoreBackup(userId, csv, { dryRun: true }));
}

export async function runRestore(csv: string) {
  const result = await withFile(csv, (userId) => restoreBackup(userId, csv, { dryRun: false }));
  if (result.success) revalidatePath("/dashboard", "layout");
  return result;
}
