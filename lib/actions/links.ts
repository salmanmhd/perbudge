"use server";

import { revalidatePath } from "next/cache";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import Loan from "@/lib/models/loan";
import Ledger from "@/lib/models/ledger";
import { setTransactionLink, type LinkTarget } from "@/lib/links";
import { errorMessage } from "@/lib/errors";
import { ledgerOutstanding } from "@/lib/finance";

export interface LinkOptions {
  loans: { id: string; label: string }[];
  owed: { id: string; label: string; direction: "receivable" | "payable" }[];
}

/** What a transaction can be linked to: active EMIs and open debts. */
export async function getLinkOptions(): Promise<LinkOptions> {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { loans: [], owed: [] };
  const [loans, owed] = await Promise.all([
    Loan.find({ userId: userObjectId, status: "active" }).select("name emiAmount").lean(),
    Ledger.find({ userId: userObjectId, status: "open" }).sort({ date: -1 }).limit(40).lean(),
  ]);
  return {
    loans: loans.map((l) => ({ id: String(l._id), label: l.name })),
    owed: owed
      .filter((o) => ledgerOutstanding(o) > 0)
      .map((o) => ({
        id: String(o._id),
        direction: o.direction,
        label: `${o.direction === "receivable" ? "From" : "To"} ${o.counterpartyName} · ₹${Math.round(ledgerOutstanding(o)).toLocaleString("en-IN")}`,
      })),
  };
}

/** Link a transaction to an EMI or a debt, or clear it with null. */
export async function linkTransaction(txId: string, target: LinkTarget | null) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };
  try {
    const res = await setTransactionLink(userObjectId, txId, target);
    if (!res.ok) return { success: false, error: res.error };
    revalidatePath("/dashboard", "layout");
    return { success: true };
  } catch (error) {
    console.error("linkTransaction error:", error);
    return { success: false, error: errorMessage(error) || "Couldn't link that." };
  }
}
