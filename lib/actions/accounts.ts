"use server";

import { revalidatePath } from "next/cache";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import Account from "@/lib/models/account";
import Transaction from "@/lib/models/transaction";
import Loan from "@/lib/models/loan";
import type { AccountType } from "@/lib/models/account";
import { loanOutstanding, nextDueDate, round2 } from "@/lib/finance";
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

/** Start of the current billing cycle given a billing day-of-month. */
function billingCycleStart(billingDay: number, now = new Date()): Date {
  const y = now.getFullYear();
  const m = now.getMonth();
  const clampedDay = Math.min(billingDay, new Date(y, m + 1, 0).getDate());
  const thisCycle = new Date(y, m, clampedDay);
  if (now >= thisCycle) return thisCycle;
  const prevClamped = Math.min(billingDay, new Date(y, m, 0).getDate());
  return new Date(y, m - 1, prevClamped);
}

export async function getAccounts(): Promise<AccountView[]> {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return [];

  const accounts = await Account.find({
    userId: userObjectId,
    archived: false,
  })
    .sort({ isDefault: -1, createdAt: 1 })
    .lean();

  // Spending on a credit card with no card chosen belongs to the default card,
  // or the oldest one. Counting it on every card showed one purchase N times.
  const cardsOnly = accounts.filter((a) => a.type === "credit_card");
  const fallbackCardId = String((cardsOnly.find((a) => a.isDefault) ?? cardsOnly[0])?._id ?? "");

  const views: AccountView[] = [];
  for (const acc of accounts) {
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

    if (acc.type === "credit_card") {
      const cycleStart = acc.billingCycleDay
        ? billingCycleStart(acc.billingCycleDay)
        : new Date(new Date().getFullYear(), new Date().getMonth(), 1);

      const spendAgg = await Transaction.aggregate([
        {
          $match: {
            userId: userObjectId,
            type: "expense",
            date: { $gte: cycleStart },
            $or: [
              { accountId: acc._id },
              ...(String(acc._id) === fallbackCardId
                ? [{ accountId: { $exists: false }, paymentMode: "credit_card" }]
                : []),
            ],
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]);

      // An EMI on a card holds the whole balance still to pay against the limit.
      const emis = await Loan.find({ userId: userObjectId, accountId: acc._id, status: "active" }).lean();
      const emiOutstanding = round2(emis.reduce((sum, l) => sum + loanOutstanding(l), 0));
      if (emis.length) {
        base.emiMonthly = round2(emis.reduce((sum, l) => sum + l.emiAmount, 0));
        base.emiCount = emis.length;
        base.emiOutstanding = emiOutstanding;
      }

      const cycleSpend = spendAgg[0]?.total || 0;
      base.cycleSpend = cycleSpend;
      if (acc.creditLimit && acc.creditLimit > 0) {
        const used = cycleSpend + emiOutstanding;
        base.utilizationPct = Math.round((used / acc.creditLimit) * 100);
        base.availableCredit = Math.max(0, round2(acc.creditLimit - used));
      }
      if (acc.dueDay) {
        base.nextDueISO = nextDueDate(acc.dueDay).toISOString();
      }
    }

    views.push(base);
  }

  return views;
}

export interface CardOption {
  _id: string;
  name: string;
  last4?: string;
  isDefault: boolean;
}

/** Just the credit cards, for pickers. No spend figures, so it's cheap. */
export async function getCreditCards(): Promise<CardOption[]> {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return [];
  const cards = await Account.find({ userId: userObjectId, type: "credit_card", archived: false })
    .sort({ isDefault: -1, createdAt: 1 })
    .select("name last4 isDefault")
    .lean();
  return cards.map((c) => ({ _id: String(c._id), name: c.name, last4: c.last4, isDefault: c.isDefault }));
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
