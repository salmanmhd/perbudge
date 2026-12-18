"use server";

import { revalidatePath } from "next/cache";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import Account from "@/lib/models/account";
import type { AccountType } from "@/lib/models/account";
import { nextDueDate, round2 } from "@/lib/finance";
import { computeCardUsage } from "@/lib/card-usage";
import { recordCardPayment } from "@/lib/links";
import { errorMessage } from "@/lib/errors";

export interface AccountView {
  _id: string;
  name: string;
  type: AccountType;
  creditLimit?: number;
  billingCycleDay?: number;
  dueDay?: number;
  last4?: string;
  color?: string;
  isDefault: boolean;
  /** Credit cards: amount spent in the current billing cycle (statement due) */
  cycleSpend?: number;
  /** Paid towards the bill since the statement date, and what is still owed from spending. */
  paidThisCycle?: number;
  dueNow?: number;
  /** The day the current cycle began, YYYY-MM-DD, for opening its records. */
  cycleStartKey?: string;
  utilizationPct?: number;
  nextDueISO?: string;
  /** Credit cards: monthly total of the active EMIs charged to this card. */
  emiMonthly?: number;
  emiCount?: number;
  /** What is still to be paid on those EMIs. It uses up the limit like spending does. */
  emiOutstanding?: number;
  /** Credit cards with a limit: what is left after this cycle's spend and the EMIs. */
  availableCredit?: number;
}

export async function getAccounts(): Promise<AccountView[]> {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return [];

  const [accounts, usage] = await Promise.all([
    Account.find({ userId: userObjectId, archived: false })
      .sort({ isDefault: -1, createdAt: 1 })
      .lean(),
    computeCardUsage(userObjectId),
  ]);
  const usageById = new Map(usage.map((u) => [u._id, u]));

  return accounts.map((acc): AccountView => {
    const base: AccountView = {
      _id: String(acc._id),
      name: acc.name,
      type: acc.type,
      creditLimit: acc.creditLimit,
      billingCycleDay: acc.billingCycleDay,
      dueDay: acc.dueDay,
      last4: acc.last4,
      color: acc.color,
      isDefault: acc.isDefault,
    };
    const u = acc.type === "credit_card" ? usageById.get(String(acc._id)) : undefined;
    if (!u) return base;
    return {
      ...base,
      cycleSpend: u.cycleSpend,
      paidThisCycle: u.paidThisCycle,
      dueNow: u.dueNow,
      cycleStartKey: u.cycleStartKey,
      utilizationPct: u.utilizationPct,
      availableCredit: u.availableCredit,
      emiMonthly: u.emiMonthly,
      emiCount: u.emiCount,
      emiOutstanding: u.emiCount ? u.emiOutstanding : undefined,
      nextDueISO: acc.dueDay ? nextDueDate(acc.dueDay).toISOString() : undefined,
    };
  });
}

export interface CardOption {
  _id: string;
  name: string;
  last4?: string;
  isDefault: boolean;
  creditLimit?: number;
  /** In use now: this cycle's spend plus the balance on EMIs charged to the card. */
  used: number;
}

/** The credit cards, for pickers, with how much of each limit is in use. */
export async function getCreditCards(): Promise<CardOption[]> {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return [];
  const usage = await computeCardUsage(userObjectId);
  return usage.map((c) => ({
    _id: c._id,
    name: c.name,
    last4: c.last4,
    isDefault: c.isDefault,
    creditLimit: c.creditLimit,
    used: c.used,
  }));
}

export async function createAccount(data: {
  name: string;
  type: AccountType;
  creditLimit?: number;
  billingCycleDay?: number;
  dueDay?: number;
  last4?: string;
  color?: string;
  isDefault?: boolean;
}) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };

  try {
    if (data.isDefault) {
      await Account.updateMany({ userId: userObjectId }, { $set: { isDefault: false } });
    }
    await Account.create({
      userId: userObjectId,
      name: data.name,
      type: data.type,
      creditLimit: data.creditLimit != null ? round2(Number(data.creditLimit)) : undefined,
      billingCycleDay: data.billingCycleDay,
      dueDay: data.dueDay,
      last4: data.last4,
      color: data.color,
      isDefault: data.isDefault || false,
    });
    revalidatePath("/dashboard/accounts");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    console.error("createAccount error:", error);
    return { success: false, error: errorMessage(error) || "Failed to add account." };
  }
}

export async function updateAccount(
  id: string,
  data: {
    name?: string;
    /** null clears the field. */
    creditLimit?: number | null;
    billingCycleDay?: number | null;
    dueDay?: number | null;
    last4?: string | null;
    isDefault?: boolean;
  }
) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };

  try {
    const set: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};
    if (data.name !== undefined) {
      const name = data.name.trim();
      if (!name) return { success: false, error: "Give it a name." };
      set.name = name;
    }
    const field = (key: "creditLimit" | "billingCycleDay" | "dueDay" | "last4", value: unknown) => {
      if (value === undefined) return;
      if (value === null || value === "") unset[key] = 1;
      else set[key] = key === "creditLimit" ? round2(Number(value)) : value;
    };
    field("creditLimit", data.creditLimit);
    field("billingCycleDay", data.billingCycleDay);
    field("dueDay", data.dueDay);
    field("last4", data.last4);
    for (const day of ["billingCycleDay", "dueDay"] as const) {
      const v = set[day];
      if (v !== undefined && !(Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 31)) {
        return { success: false, error: "Days are 1 to 31." };
      }
    }
    if (data.isDefault !== undefined) {
      if (data.isDefault) {
        // One default per kind, so a default bank doesn't unset the default card.
        const mine = await Account.findOne({ _id: id, userId: userObjectId }).select("type").lean();
        if (!mine) return { success: false, error: "Account not found." };
        await Account.updateMany({ userId: userObjectId, type: mine.type }, { $set: { isDefault: false } });
      }
      set.isDefault = data.isDefault;
    }
    await Account.updateOne(
      { _id: id, userId: userObjectId },
      { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) }
    );
    revalidatePath("/dashboard/accounts");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    return { success: false, error: errorMessage(error) || "Failed to update account." };
  }
}

export async function archiveAccount(id: string) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };

  await Account.updateOne(
    { _id: id, userId: userObjectId },
    { $set: { archived: true } }
  );
  revalidatePath("/dashboard/accounts");
  return { success: true };
}

/** Record a payment towards a card's bill. It is a transfer, not new spending. */
export async function payCardBill(cardId: string, data: { amount: number; date?: string }) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };
  try {
    const res = await recordCardPayment(userObjectId, cardId, data);
    if (!res.ok) return { success: false, error: res.error };
    revalidatePath("/dashboard", "layout");
    return { success: true };
  } catch (error) {
    console.error("payCardBill error:", error);
    return { success: false, error: errorMessage(error) || "Couldn't record the payment." };
  }
}
