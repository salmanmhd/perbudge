"use server";

import { revalidatePath } from "next/cache";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { createBill as createBillCore, deleteBill as deleteBillCore, listBills, markBillPaid as markPaidCore, updateBill as updateBillCore, upcoming, type BillInput, type BillView, type UpcomingItem } from "@/lib/bills";
import { getCreditCards, type CardOption } from "@/lib/actions/accounts";
import { getCategoriesForUserId } from "@/lib/categories-store";
import { categoriesForType } from "@/lib/categories";
import { errorMessage } from "@/lib/errors";

export type { BillView, UpcomingItem, BillInput };

export interface BillsData {
  bills: BillView[];
  coming: UpcomingItem[];
  categories: string[];
  cards: CardOption[];
}

export async function getBillsData(): Promise<BillsData> {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { bills: [], coming: [], categories: [], cards: [] };
  const [bills, coming, cats, cards] = await Promise.all([
    listBills(userObjectId),
    upcoming(userObjectId, 14),
    getCategoriesForUserId(userObjectId),
    getCreditCards(),
  ]);
  return { bills, coming, categories: categoriesForType(cats, "expense").map((c) => c.label), cards };
}

async function run<T extends { ok: boolean }>(fn: (userId: NonNullable<Awaited<ReturnType<typeof ensureUserInDb>>>) => Promise<T>) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false as const, error: "Unauthorized" };
  try {
    const res = await fn(userObjectId);
    if (!(res as { ok: boolean }).ok) {
      const bad = res as unknown as { error: string; code?: string };
      return { success: false as const, error: bad.error, code: bad.code };
    }
    revalidatePath("/dashboard", "layout");
    return { success: true as const };
  } catch (error) {
    console.error("bills action failed:", error);
    return { success: false as const, error: errorMessage(error) || "Something went wrong." };
  }
}

export const createBill = async (data: BillInput) => run((u) => createBillCore(u, data));
export const updateBill = async (id: string, data: BillInput & { active?: boolean }) => run((u) => updateBillCore(u, id, data));
export const markBillPaid = async (id: string, args: { amount?: number; date?: string; force?: boolean } = {}) => run((u) => markPaidCore(u, id, args));

export async function deleteBill(id: string) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };
  await deleteBillCore(userObjectId, id);
  revalidatePath("/dashboard", "layout");
  return { success: true };
}
