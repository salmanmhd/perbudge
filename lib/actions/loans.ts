"use server";

import { revalidatePath } from "next/cache";
import type mongoose from "mongoose";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import Loan, { type ILoan } from "@/lib/models/loan";
import Account from "@/lib/models/account";
import {
  loanOutstanding,
  loanRemainingEmis,
  loanProgressPct,
  nextDueDate,
  round2,
} from "@/lib/finance";
import { errorMessage } from "@/lib/errors";
import { loanPayments, recordEmiPayment } from "@/lib/links";

export interface LoanView {
  _id: string;
  name: string;
  lender?: string;
  principal: number;
  emiAmount: number;
  interestRate?: number;
  tenureMonths: number;
  emisPaid: number;
  dueDay: number;
  startDate: string;
  status: "active" | "closed";
  notes?: string;
  /** The credit card the EMI is charged to. */
  accountId?: string;
  cardName?: string;
  // derived
  remainingEmis: number;
  outstanding: number;
  progressPct: number;
  nextDueISO: string;
}

function toView(loan: ILoan & { _id: unknown }, cardNames: Map<string, string> = new Map()): LoanView {
  const accountId = loan.accountId ? String(loan.accountId) : undefined;
  return {
    accountId,
    cardName: accountId ? cardNames.get(accountId) : undefined,
    _id: String(loan._id),
    name: loan.name,
    lender: loan.lender,
    principal: loan.principal,
    emiAmount: loan.emiAmount,
    interestRate: loan.interestRate,
    tenureMonths: loan.tenureMonths,
    emisPaid: loan.emisPaid,
    dueDay: loan.dueDay,
    startDate: new Date(loan.startDate).toISOString(),
    status: loan.status,
    notes: loan.notes,
    remainingEmis: loanRemainingEmis(loan),
    outstanding: loanOutstanding(loan),
    progressPct: loanProgressPct(loan),
    nextDueISO: nextDueDate(loan.dueDay).toISOString(),
  };
}

export async function getLoans(): Promise<LoanView[]> {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return [];

  const loans = await Loan.find({ userId: userObjectId })
    .sort({ status: 1, createdAt: -1 })
    .lean();

  const cards = await Account.find({ userId: userObjectId, type: "credit_card" }).select("name last4").lean();
  const names = new Map(cards.map((c) => [String(c._id), c.last4 ? `${c.name} ·${c.last4}` : c.name]));
  return loans.map((l) => toView(l, names));
}

/** Total EMI outflow per month across all active loans. */
export async function getMonthlyEmiTotal(): Promise<number> {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return 0;

  const agg = await Loan.aggregate([
    { $match: { userId: userObjectId, status: "active" } },
    { $group: { _id: null, total: { $sum: "$emiAmount" } } },
  ]);
  return agg[0]?.total || 0;
}

export interface LoanInput {
  name: string;
  lender?: string;
  principal: number;
  emiAmount: number;
  interestRate?: number;
  tenureMonths: number;
  emisPaid?: number;
  dueDay: number;
  startDate?: string;
  notes?: string;
  /** The credit card the EMI is charged to. null or "" for none. */
  accountId?: string | null;
}

/**
 * Validate + normalise a loan payload. Returns a cleaned object ready for the
 * DB, or an error string describing the first problem. Amounts are rounded to
 * paise; counts/days are floored to integers so bad client input can't reach
 * Mongoose (which otherwise fails with a cryptic ValidationError).
 */
interface NormalizedLoan {
  name: string;
  lender?: string;
  principal: number;
  emiAmount: number;
  interestRate?: number;
  tenureMonths: number;
  emisPaid: number;
  dueDay: number;
  notes?: string;
  startDate?: Date;
}

function normalizeLoan(
  data: LoanInput
): { value: NormalizedLoan; error?: undefined } | { value?: undefined; error: string } {
  const name = (data.name || "").trim();
  if (!name) return { error: "Give the loan a name." };

  const emiAmount = round2(Number(data.emiAmount));
  if (!Number.isFinite(emiAmount) || emiAmount <= 0)
    return { error: "Monthly EMI must be a number greater than 0." };

  const tenureMonths = Math.floor(Number(data.tenureMonths));
  if (!Number.isFinite(tenureMonths) || tenureMonths < 1)
    return { error: "Total EMIs must be at least 1." };

  const emisPaid = Math.max(0, Math.floor(Number(data.emisPaid) || 0));
  if (emisPaid > tenureMonths)
    return { error: "EMIs paid can't exceed the total number of EMIs." };

  const dueDay = Math.floor(Number(data.dueDay));
  if (!Number.isFinite(dueDay) || dueDay < 1 || dueDay > 31)
    return { error: "Due day must be between 1 and 31." };

  const principalRaw = round2(Number(data.principal));
  const principal =
    Number.isFinite(principalRaw) && principalRaw > 0
      ? principalRaw
      : round2(emiAmount * tenureMonths);

  return {
    value: {
      name,
      lender: data.lender?.trim() || undefined,
      principal,
      emiAmount,
      interestRate:
        data.interestRate != null && Number.isFinite(Number(data.interestRate))
          ? Number(data.interestRate)
          : undefined,
      tenureMonths,
      emisPaid,
      dueDay,
      notes: data.notes?.trim() || undefined,
      startDate: data.startDate ? new Date(data.startDate) : undefined,
    },
  };
}

/** The card id when it is one of the user's credit cards, null for none, false when invalid. */
async function ownCardId(userId: mongoose.Types.ObjectId, id: string | null | undefined): Promise<string | null | false> {
  if (!id) return null;
  const ok = await Account.exists({ _id: id, userId, type: "credit_card", archived: false });
  return ok ? id : false;
}

export async function createLoan(data: LoanInput) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };

  const norm = normalizeLoan(data);
  if (norm.error !== undefined) return { success: false, error: norm.error };
  const value = norm.value;

  try {
    const cardId = await ownCardId(userObjectId, data.accountId);
    if (cardId === false) return { success: false, error: "That card isn't available." };
    await Loan.create({
      userId: userObjectId,
      ...value,
      accountId: cardId || undefined,
      status: value.emisPaid >= value.tenureMonths ? "closed" : "active",
      startDate: value.startDate || new Date(),
    });
    revalidatePath("/dashboard/loans");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    console.error("createLoan error:", error);
    return { success: false, error: errorMessage(error) || "Failed to add loan." };
  }
}

/** Edit an existing loan's details (fix a typo, revise EMI count, etc.). */
export async function updateLoan(id: string, data: LoanInput) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };

  const norm = normalizeLoan(data);
  if (norm.error !== undefined) return { success: false, error: norm.error };
  const value = norm.value;

  try {
    const loan = await Loan.findOne({ _id: id, userId: userObjectId });
    if (!loan) return { success: false, error: "Loan not found." };
    const cardId = await ownCardId(userObjectId, data.accountId);
    if (cardId === false) return { success: false, error: "That card isn't available." };
    loan.set("accountId", cardId || undefined);

    loan.name = value.name;
    loan.lender = value.lender;
    loan.principal = value.principal;
    loan.emiAmount = value.emiAmount;
    loan.interestRate = value.interestRate;
    loan.tenureMonths = value.tenureMonths;
    loan.emisPaid = value.emisPaid;
    loan.dueDay = value.dueDay;
    loan.notes = value.notes;
    if (value.startDate) loan.startDate = value.startDate;
    loan.status = value.emisPaid >= value.tenureMonths ? "closed" : "active";
    await loan.save();

    revalidatePath("/dashboard/loans");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    console.error("updateLoan error:", error);
    return { success: false, error: errorMessage(error) || "Failed to update loan." };
  }
}

/**
 * Record one EMI as paid. This adds a dated expense linked to the loan, so the
 * payment shows in spending and in the loan's history, and the loan moves on.
 * The budget already reserves the EMI each month, so a linked payment is left
 * out of everyday spending there and nothing is counted twice.
 */
export async function payEmi(id: string, opts: { amount?: number; date?: string; force?: boolean } = {}) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };
  try {
    const res = await recordEmiPayment(userObjectId, id, opts);
    if (!res.ok) return { success: false, error: res.error, code: res.code };
    revalidatePath("/dashboard", "layout");
    return { success: true, amount: res.amount };
  } catch (error) {
    console.error("payEmi error:", error);
    return { success: false, error: errorMessage(error) || "Couldn't record the payment." };
  }
}

/** The payments recorded against a loan, newest first. */
export async function getLoanPayments(id: string) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return [];
  return loanPayments(userObjectId, id);
}

export async function deleteLoan(id: string) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };
  await Loan.deleteOne({ _id: id, userId: userObjectId });
  revalidatePath("/dashboard/loans");
  return { success: true };
}
