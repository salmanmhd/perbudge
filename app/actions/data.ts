"use server";

import { revalidatePath } from "next/cache";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { commitImport, ImportError, previewImport } from "@/lib/data/bulk-import";
import { restoreBackup } from "@/lib/data/backup";

/** Matches the server action body limit in next.config.ts, with headroom. */
const MAX_CHARS = 4_000_000;

async function withFile<T>(csv: string, work: (userId: NonNullable<Awaited<ReturnType<typeof ensureUserInDb>>>) => Promise<T>) {
  try {
    const userId = await ensureUserInDb();
    if (!userId) return { success: false as const, error: "Please sign in again." };
    if (typeof csv !== "string" || csv.length > MAX_CHARS) {
      return { success: false as const, error: "The file is too large (4 MB at most)." };
    }
    return { success: true as const, data: await work(userId) };
  } catch (error) {
    if (error instanceof ImportError) return { success: false as const, error: error.message };
    console.error("Data import error:", error);
    return { success: false as const, error: "Could not process that file. Please try again." };
  }
}

export async function previewBulkUpload(csv: string) {
  return withFile(csv, (userId) => previewImport(userId, csv));
}

export async function runBulkUpload(csv: string, lines: number[]) {
  const result = await withFile(csv, (userId) => commitImport(userId, csv, lines.map(Number)));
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
