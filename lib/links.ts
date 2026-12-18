/**
 * Connects a transaction to what it pays for: an EMI instalment, a credit-card
 * bill, a debt being settled, or a recurring bill. One place, used by the web
 * app, Telegram and the AI connector, so they all keep the same books.
 *
 * Not a "use server" module: it takes a userId, so it must not be client-callable.
 */
import type mongoose from "mongoose";
import Transaction from "@/lib/models/transaction";
import type { TransactionLinkKind } from "@/lib/models/transaction";
import Loan from "@/lib/models/loan";
import Account from "@/lib/models/account";
import Ledger from "@/lib/models/ledger";
import { getCategoriesForUserId } from "@/lib/categories-store";
import { categoriesForType, findCategory } from "@/lib/categories";
import { istDateKey, istMidnight, istMonthStart } from "@/lib/time";
import { loanRemainingEmis, round2 } from "@/lib/finance";

type Id = mongoose.Types.ObjectId;

export type LinkResult<T> = ({ ok: true } & T) | { ok: false; error: string; code?: "already" | "closed" };

/** "YYYY-MM-DD" (India time) as an instant; today keeps the current time of day. */
export function dayToDate(day?: string): Date | null {
  if (!day) return new Date();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  if (day === istDateKey()) return new Date();
  const [y, m, d] = day.split("-").map(Number);
  const date = istMidnight(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** First of these the user has, else "Others", else the first expense category. */
async function pickCategory(userId: Id, type: "expense" | "income", prefer: string[]): Promise<string> {
  const cats = categoriesForType(await getCategoriesForUserId(userId), type);
  for (const name of [...prefer, "others"]) {
    const hit = findCategory(cats, name);
    if (hit) return hit.label;
  }
  return cats[0]?.label ?? "Others";
}

/** Moves a loan's paid count by one and keeps its open/closed state right. */
function stepLoan(loan: InstanceType<typeof Loan>, by: 1 | -1) {
  loan.emisPaid = Math.min(loan.tenureMonths, Math.max(0, loan.emisPaid + by));
  loan.status = loan.emisPaid >= loan.tenureMonths ? "closed" : "active";
}

/* ── EMI payments ─────────────────────────────────────────────────────── */

export interface EmiPaymentArgs {
  amount?: number;
  /** YYYY-MM-DD, India time. Default today. */
  date?: string;
  /** Record a second payment in a month that already has one. */
  force?: boolean;
  /** A retry with the same key returns the payment already saved. */
  requestId?: string;
}

/** Records one EMI as paid: a dated expense linked to the loan, and the loan moves on. */
export async function recordEmiPayment(userId: Id, loanId: string, args: EmiPaymentArgs = {}): Promise<LinkResult<{ transactionId: string; emisPaid: number; emisLeft: number; amount: number }>> {
  const loan = await Loan.findOne({ _id: loanId, userId });
  if (!loan) return { ok: false, error: "Loan not found." };
  if (loan.emisPaid >= loan.tenureMonths) return { ok: false, error: "All EMIs are already paid.", code: "closed" };

  const importKey = args.requestId ? `emi:${args.requestId.slice(0, 60)}` : undefined;
  if (importKey) {
    const done = await Transaction.findOne({ userId, importKey }).lean();
    if (done) return { ok: true, transactionId: String(done._id), emisPaid: loan.emisPaid, emisLeft: loanRemainingEmis(loan), amount: done.amount };
  }

  const amount = round2(Number(args.amount ?? loan.emiAmount));
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Amount must be greater than 0." };
  const date = dayToDate(args.date);
  if (!date) return { ok: false, error: "Date must look like 2026-12-18." };

  if (!args.force) {
    const thisMonth = await Transaction.findOne({
      userId,
      "link.kind": "loan",
      "link.id": loan._id,
      date: { $gte: istMonthStart(0) },
    })
      .sort({ date: -1 })
      .lean();
    if (thisMonth) {
      return {
        ok: false,
        code: "already",
        error: `An EMI for ${loan.name} was already recorded on ${istDateKey(thisMonth.date)} (₹${thisMonth.amount.toLocaleString("en-IN")}).`,
      };
    }
  }

  const tx = await Transaction.create({
    userId,
    amount,
    category: await pickCategory(userId, "expense", ["emi", "emis", "loan", "loans", "bills"]),
    type: "expense",
    // On a card, the instalment is billed to it like any other charge.
    paymentMode: loan.accountId ? "credit_card" : "cash",
    accountId: loan.accountId,
    link: { kind: "loan", id: loan._id },
    note: `EMI · ${loan.name}`,
    counterparty: loan.lender || undefined,
    date,
    isRecurring: true,
    importKey,
  });

  stepLoan(loan, 1);
  await loan.save();
  return { ok: true, transactionId: String(tx._id), emisPaid: loan.emisPaid, emisLeft: loanRemainingEmis(loan), amount };
}

/* ── Credit-card bill payments ────────────────────────────────────────── */

/** Money paid towards a card's bill. A transfer, so it is not counted as spending again. */
export async function recordCardPayment(userId: Id, cardId: string, args: { amount: number; date?: string; requestId?: string }): Promise<LinkResult<{ transactionId: string; amount: number; card: string }>> {
  const card = await Account.findOne({ _id: cardId, userId, type: "credit_card", archived: false });
  if (!card) return { ok: false, error: "Card not found." };

  const importKey = args.requestId ? `cardpay:${args.requestId.slice(0, 60)}` : undefined;
  if (importKey) {
    const done = await Transaction.findOne({ userId, importKey }).lean();
    if (done) return { ok: true, transactionId: String(done._id), amount: done.amount, card: card.name };
  }

  const amount = round2(Number(args.amount));
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Amount must be greater than 0." };
  const date = dayToDate(args.date);
  if (!date) return { ok: false, error: "Date must look like 2026-12-18." };

  const tx = await Transaction.create({
    userId,
    amount,
    category: "Card bill",
    type: "transfer",
    paymentMode: "cash",
    accountId: card._id,
    link: { kind: "card_bill", id: card._id },
    note: `Paid ${card.name} bill`,
    date,
    isRecurring: false,
    importKey,
  });
  return { ok: true, transactionId: String(tx._id), amount, card: card.name };
}

/* ── Linking an entry that already exists ─────────────────────────────── */

export interface LinkTarget {
  kind: Extract<TransactionLinkKind, "loan" | "owed">;
  id: string;
}

/** Attach an existing transaction to an EMI or a debt, or detach it (target null). */
export async function setTransactionLink(userId: Id, txId: string, target: LinkTarget | null): Promise<LinkResult<{ label: string | null }>> {
  const tx = await Transaction.findOne({ _id: txId, userId });
  if (!tx) return { ok: false, error: "Transaction not found." };
  if (tx.link?.kind === "card_bill" || tx.link?.kind === "bill") {
    return { ok: false, error: "This entry was made by a card payment or a bill. Delete it to undo." };
  }

  // Leaving an EMI takes the instalment back off the loan.
  if (tx.link?.kind === "loan" && !(target?.kind === "loan" && target.id === String(tx.link.id))) {
    const old = await Loan.findOne({ _id: tx.link.id, userId });
    if (old) {
      stepLoan(old, -1);
      await old.save();
    }
  }

  if (!target) {
    await Transaction.updateOne({ _id: tx._id, userId }, { $unset: { link: 1 } });
    return { ok: true, label: null };
  }

  if (target.kind === "loan") {
    if (tx.type !== "expense") return { ok: false, error: "Only an expense can be an EMI payment." };
    const loan = await Loan.findOne({ _id: target.id, userId });
    if (!loan) return { ok: false, error: "Loan not found." };
    const already = tx.link?.kind === "loan" && String(tx.link.id) === target.id;
    if (!already) {
      if (loan.emisPaid >= loan.tenureMonths) return { ok: false, error: "All EMIs are already paid.", code: "closed" };
      stepLoan(loan, 1);
      await loan.save();
    }
    await Transaction.updateOne({ _id: tx._id, userId }, { $set: { link: { kind: "loan", id: loan._id } } });
    return { ok: true, label: `EMI · ${loan.name}` };
  }

  const entry = await Ledger.findOne({ _id: target.id, userId });
  if (!entry) return { ok: false, error: "That entry was not found." };
  // Money in settles what they owe you; money out settles what you owe.
  const wants = entry.direction === "receivable" ? "income" : "expense";
  if (tx.type !== wants) return { ok: false, error: `This must be ${wants === "income" ? "money received" : "money paid"} to settle it.` };
  await Transaction.updateOne({ _id: tx._id, userId }, { $set: { link: { kind: "owed", id: entry._id } } });
  return { ok: true, label: `Settlement · ${entry.counterpartyName}` };
}

/* ── Settling money owed, with the money that moved ──────────────────── */

/** Settle part or all of a debt and record the payment as a transaction. */
export async function settleOwedWithTransaction(userId: Id, entryId: string, amount?: number, date?: string): Promise<LinkResult<{ transactionId: string; settled: number }>> {
  const entry = await Ledger.findOne({ _id: entryId, userId });
  if (!entry) return { ok: false, error: "Entry not found." };
  const outstanding = round2(entry.amount - entry.settledAmount);
  if (outstanding <= 0) return { ok: false, error: "Already settled." };

  const pay = round2(Math.min(outstanding, Number(amount ?? outstanding)));
  if (!Number.isFinite(pay) || pay <= 0) return { ok: false, error: "Amount must be greater than 0." };
  const when = dayToDate(date);
  if (!when) return { ok: false, error: "Date must look like 2026-12-18." };

  const income = entry.direction === "receivable";
  const tx = await Transaction.create({
    userId,
    amount: pay,
    category: await pickCategory(userId, income ? "income" : "expense", income ? [] : ["others"]),
    type: income ? "income" : "expense",
    paymentMode: "cash",
    link: { kind: "owed", id: entry._id },
    tags: ["settlement"],
    note: `${income ? "Received from" : "Paid to"} ${entry.counterpartyName}`,
    counterparty: entry.counterpartyName,
    date: when,
    isRecurring: false,
  });

  entry.settledAmount = round2(Math.min(entry.amount, entry.settledAmount + pay));
  if (entry.settledAmount >= entry.amount) entry.status = "settled";
  await entry.save();
  return { ok: true, transactionId: String(tx._id), settled: pay };
}

/**
 * Undo what a linked transaction did, before it is deleted: an EMI goes back on
 * the loan, and a settlement made with it reopens the debt.
 */
export async function releaseLinkOnDelete(userId: Id, tx: { amount: number; date?: Date; tags?: string[]; link?: { kind: string; id: Id } | null }) {
  if (!tx.link) return;
  if (tx.link.kind === "bill" && tx.date) {
    const { releaseBillPayment } = await import("@/lib/bills");
    await releaseBillPayment(userId, tx.link.id, tx.date);
    return;
  }
  if (tx.link.kind === "loan") {
    const loan = await Loan.findOne({ _id: tx.link.id, userId });
    if (loan) {
      stepLoan(loan, -1);
      await loan.save();
    }
  } else if (tx.link.kind === "owed" && tx.tags?.includes("settlement")) {
    const entry = await Ledger.findOne({ _id: tx.link.id, userId });
    if (entry) {
      entry.settledAmount = Math.max(0, round2(entry.settledAmount - tx.amount));
      entry.status = entry.settledAmount >= entry.amount ? "settled" : "open";
      await entry.save();
    }
  }
}

/* ── Reading ──────────────────────────────────────────────────────────── */

/** "EMI · Phone" style names for the links on a page of transactions. */
export async function linkLabels(userId: Id, txs: { link?: { kind: string; id: unknown } | null }[]): Promise<Map<string, string>> {
  const ids = (kind: string) => [...new Set(txs.filter((t) => t.link?.kind === kind).map((t) => String(t.link!.id)))];
  const [loans, cards, owed] = await Promise.all([
    ids("loan").length ? Loan.find({ userId, _id: { $in: ids("loan") } }).select("name").lean() : [],
    ids("card_bill").length ? Account.find({ userId, _id: { $in: ids("card_bill") } }).select("name").lean() : [],
    ids("owed").length ? Ledger.find({ userId, _id: { $in: ids("owed") } }).select("counterpartyName").lean() : [],
  ]);
  const map = new Map<string, string>();
  for (const l of loans) map.set(`loan:${l._id}`, `EMI · ${l.name}`);
  for (const c of cards) map.set(`card_bill:${c._id}`, `Card bill · ${c.name}`);
  for (const o of owed) map.set(`owed:${o._id}`, `Settlement · ${o.counterpartyName}`);
  return map;
}

/** The dated payments recorded against a loan, newest first. */
export async function loanPayments(userId: Id, loanId: string, limit = 12) {
  const rows = await Transaction.find({ userId, "link.kind": "loan", "link.id": loanId })
    .sort({ date: -1 })
    .limit(limit)
    .select("amount date paymentMode")
    .lean();
  return rows.map((r) => ({ id: String(r._id), date: istDateKey(r.date), amount: r.amount, onCard: r.paymentMode === "credit_card" }));
}
