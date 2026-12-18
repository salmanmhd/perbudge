"use server";

import { revalidatePath } from "next/cache";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { dismissNote, listNotes, type NoteView } from "@/lib/ai-notes";

export type { NoteView };

export async function getAiNotes(): Promise<NoteView[]> {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return [];
  return listNotes(userObjectId, 20);
}

export async function dismissAiNote(id: string) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };
  const ok = await dismissNote(userObjectId, id);
  revalidatePath("/dashboard/insights");
  return ok ? { success: true } : { success: false, error: "Note not found." };
}
