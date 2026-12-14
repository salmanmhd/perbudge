"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import Account from "@/lib/models/account";
import Transaction from "@/lib/models/transaction";
import { round2 } from "@/lib/finance";
import type { OfflineEntry } from "@/lib/offline/outbox";

/**
 * Uploads what was entered without a connection. `saved` can be removed from
 * the device; `rejected` can never be saved and should be shown to the user.
 */
export async function saveOfflineEntries(entries: OfflineEntry[]) {
  const [{ userId: owner }, userId] = await Promise.all([auth(), ensureUserInDb()]);
  const saved: string[] = [];
  const rejected: string[] = [];
  if (!owner || !userId || !Array.isArray(entries)) return { saved, rejected };

  for (const entry of entries.slice(0, 200)) {
    if (entry?.owner !== owner) continue;
    const id = String(entry.id).slice(0, 60);
    const amount = round2(Number(entry.amount));
    const note = String(entry.note ?? "").trim().slice(0, 120);
    const category = String(entry.category ?? "").trim().slice(0, 30);
    const date = new Date(String(entry.date));
    if (
      !(amount > 0 && amount < 1e10) ||
      !note ||
      !category ||
      !["expense", "income", "transfer"].includes(entry.type) ||
      Number.isNaN(date.getTime())
    ) {
      rejected.push(id);
      continue;
    }
    const card =
      typeof entry.accountId === "string" && /^[a-f\d]{24}$/i.test(entry.accountId)
        ? await Account.exists({ _id: entry.accountId, userId })
        : null;
    try {
      await Transaction.create({
        userId,
        amount,
        note,
        category,
        date,
        type: entry.type,
        paymentMode: entry.paymentMode === "credit_card" ? "credit_card" : "cash",
        accountId: card?._id,
        counterparty: entry.counterparty ? String(entry.counterparty).slice(0, 80) : undefined,
        isRecurring: Boolean(entry.isRecurring),
        importKey: `offline:${id}`,
      });
      saved.push(id);
    } catch (error) {
      // Already there: an earlier upload got through and its reply didn't.
      if ((error as { code?: number }).code === 11000) saved.push(id);
      else console.error("Offline entry not saved:", error);
    }
  }

  if (saved.length) revalidatePath("/dashboard", "layout");
  return { saved, rejected };
}
