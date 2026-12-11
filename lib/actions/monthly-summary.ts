"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import User from "@/lib/models/user";
import { ensureMonthlySummary, getStoredMonthlySummary } from "@/lib/monthly-ai-summary";

/** Generate (once) and return the AI recap for a finished month of the signed-in user. */
export async function generateMyMonthlySummary(month: string) {
  const userId = await ensureUserInDb();
  const { userId: clerkId } = await auth();
  if (!userId || !clerkId) return { success: false as const, error: "Unauthorized" };
  const user = await User.findOne({ clerkId }).select("firstName").lean();
  const res = await ensureMonthlySummary(userId, month, user?.firstName);
  if (!res) {
    return {
      success: false as const,
      error: "Couldn't write a summary: the month has no transactions, isn't over yet, or AI is unavailable.",
    };
  }
  revalidatePath("/dashboard/transactions");
  return { success: true as const, text: res.text };
}

/** Stored recap for the signed-in user, without generating one. */
export async function getMyMonthlySummary(month: string): Promise<string | null> {
  const userId = await ensureUserInDb();
  if (!userId || !/^\d{4}-\d{2}$/.test(month)) return null;
  const doc = await getStoredMonthlySummary(userId, month);
  return doc?.text ?? null;
}
