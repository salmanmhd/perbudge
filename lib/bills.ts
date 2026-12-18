/**
 * Recurring bills: when each is due, marking one paid, and what is coming up
 * across bills, EMIs, card bills and money owed.
 *
 * Not a "use server" module: it takes a userId, so it must not be client-callable.
 */
import type mongoose from "mongoose";
import RecurringBill, { type IRecurringBill } from "@/lib/models/recurring-bill";
import Transaction from "@/lib/models/transaction";
import Loan from "@/lib/models/loan";
import Ledger from "@/lib/models/ledger";
import Account from "@/lib/models/account";
import { computeCardUsage } from "@/lib/card-usage";
import { getCategoriesForUserId } from "@/lib/categories-store";
import { categoriesForType, findCategory } from "@/lib/categories";
import { dayToDate, type LinkResult } from "@/lib/links";
import { istDateKey, istMonthStart, istParts } from "@/lib/time";
import { ledgerOutstanding, round2 } from "@/lib/finance";

type Id = mongoose.Types.ObjectId;

export type BillState = "paid" | "overdue" | "due_today" | "upcoming";

export interface BillStatus {
  /** The date it is next due, YYYY-MM-DD. For a bill paid this month, next month's. */
  dueKey: string;
  /** Days from today to dueKey; negative when overdue. */
  days: number;
  state: BillState;
}

const DAY = 86_400_000;
const keyToUtc = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

/** The due date for a bill in a month (YYYY-MM), clamped to that month's length. */
function dueInMonth(monthKey: string, dayOfMonth: number) {
  const [y, m] = monthKey.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${monthKey}-${String(Math.min(dayOfMonth, last)).padStart(2, "0")}`;
}

const nextMonthKey = (monthKey: string) => {
  const [y, m] = monthKey.split("-").map(Number);
  return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}`;
};

export function billStatus(bill: Pick<IRecurringBill, "dayOfMonth" | "lastPaidMonth">, now: Date = new Date()): BillStatus {
  const today = istDateKey(now);
  const month = today.slice(0, 7);
  const paid = bill.lastPaidMonth === month;
  const dueKey = dueInMonth(paid ? nextMonthKey(month) : month, bill.dayOfMonth);
  const days = Math.round((keyToUtc(dueKey) - keyToUtc(today)) / DAY);
  return { dueKey, days, state: paid ? "paid" : days < 0 ? "overdue" : days === 0 ? "due_today" : "upcoming" };
}

export interface BillInput {
  name: string;
  amount: number;
  dayOfMonth: number;
  category?: string;
  accountId?: string | null;
  remindDaysBefore?: number;
}

async function resolveCategory(userId: Id, name?: string) {
  const cats = categoriesForType(await getCategoriesForUserId(userId), "expense");
  return (name ? findCategory(cats, name)?.label : undefined) ?? findCategory(cats, "bills")?.label ?? cats[0]?.label ?? "Bills";
}

async function ownCard(userId: Id, id?: string | null) {
  if (!id) return null;
  const ok = await Account.exists({ _id: id, userId, type: "credit_card", archived: false });
  return ok ? id : false;
}

function cleanInput(data: BillInput): { error: string } | { name: string; amount: number; dayOfMonth: number; remindDaysBefore: number } {
  const name = (data.name ?? "").trim().slice(0, 80);
  if (!name) return { error: "Give the bill a name." };
  const amount = round2(Number(data.amount));
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Amount must be greater than 0." };
  const dayOfMonth = Math.floor(Number(data.dayOfMonth));
  if (!Number.isFinite(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) return { error: "Due day must be between 1 and 31." };
  const remind = Math.min(14, Math.max(0, Math.floor(Number(data.remindDaysBefore ?? 1))));
  return { name, amount, dayOfMonth, remindDaysBefore: Number.isFinite(remind) ? remind : 1 };
}

export async function createBill(userId: Id, data: BillInput): Promise<LinkResult<{ id: string }>> {
  const clean = cleanInput(data);
  if ("error" in clean) return { ok: false, error: clean.error };
  const card = await ownCard(userId, data.accountId);
  if (card === false) return { ok: false, error: "That card isn't available." };
  const today = istDateKey();
  const month = today.slice(0, 7);
  // A bill whose day has already passed this month first falls due next month.
  const startsNextMonth = dueInMonth(month, clean.dayOfMonth) < today;
  const bill = await RecurringBill.create({
    userId,
    ...clean,
    category: await resolveCategory(userId, data.category),
    accountId: card || undefined,
    lastPaidMonth: startsNextMonth ? month : undefined,
  });
  return { ok: true, id: String(bill._id) };
}

export async function updateBill(userId: Id, id: string, data: BillInput & { active?: boolean }): Promise<LinkResult<object>> {
  const clean = cleanInput(data);
  if ("error" in clean) return { ok: false, error: clean.error };
  const card = await ownCard(userId, data.accountId);
  if (card === false) return { ok: false, error: "That card isn't available." };
  const bill = await RecurringBill.findOne({ _id: id, userId });
  if (!bill) return { ok: false, error: "Bill not found." };
  Object.assign(bill, clean, { category: await resolveCategory(userId, data.category) });
  if (data.active !== undefined) bill.active = data.active;
  bill.set("accountId", card || undefined);
  await bill.save();
  return { ok: true };
}

export async function deleteBill(userId: Id, id: string) {
  await RecurringBill.deleteOne({ _id: id, userId });
}

/** Marks this month's bill paid: a dated expense linked to the bill. */
export async function markBillPaid(
  userId: Id,
  id: string,
  args: { amount?: number; date?: string; force?: boolean; requestId?: string } = {}
): Promise<LinkResult<{ transactionId: string; amount: number }>> {
  const bill = await RecurringBill.findOne({ _id: id, userId });
  if (!bill) return { ok: false, error: "Bill not found." };

  const importKey = args.requestId ? `bill:${args.requestId.slice(0, 60)}` : undefined;
  if (importKey) {
    const done = await Transaction.findOne({ userId, importKey }).lean();
    if (done) return { ok: true, transactionId: String(done._id), amount: done.amount };
  }

  const amount = round2(Number(args.amount ?? bill.amount));
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Amount must be greater than 0." };
  const date = dayToDate(args.date);
  if (!date) return { ok: false, error: "Date must look like 2026-12-18." };
  const month = istDateKey(date).slice(0, 7);

  if (bill.lastPaidMonth === month && !args.force) {
    return { ok: false, code: "already", error: `${bill.name} is already marked paid for this month.` };
  }

  const tx = await Transaction.create({
    userId,
    amount,
    category: bill.category,
    type: "expense",
    paymentMode: bill.accountId ? "credit_card" : "cash",
    accountId: bill.accountId,
    link: { kind: "bill", id: bill._id },
    note: bill.name,
    date,
    isRecurring: true,
    importKey,
  });
  if (!bill.lastPaidMonth || bill.lastPaidMonth < month) {
    bill.lastPaidMonth = month;
    await bill.save();
  }
  return { ok: true, transactionId: String(tx._id), amount };
}

/** When a bill's payment is deleted, the month it covered is unpaid again. */
export async function releaseBillPayment(userId: Id, billId: Id, paidOn: Date) {
  const bill = await RecurringBill.findOne({ _id: billId, userId });
  if (bill && bill.lastPaidMonth === istDateKey(paidOn).slice(0, 7)) {
    bill.lastPaidMonth = undefined;
    await bill.save();
  }
}

export interface BillView {
  id: string;
  name: string;
  amount: number;
  dayOfMonth: number;
  category: string;
  accountId?: string;
  cardName?: string;
  remindDaysBefore: number;
  active: boolean;
  status: BillStatus;
}

export async function listBills(userId: Id): Promise<BillView[]> {
  const [bills, cards] = await Promise.all([
    RecurringBill.find({ userId }).sort({ active: -1, dayOfMonth: 1, name: 1 }).lean(),
    Account.find({ userId, type: "credit_card" }).select("name").lean(),
  ]);
  const names = new Map(cards.map((c) => [String(c._id), c.name]));
  return bills.map((b) => ({
    id: String(b._id),
    name: b.name,
    amount: b.amount,
    dayOfMonth: b.dayOfMonth,
    category: b.category,
    accountId: b.accountId ? String(b.accountId) : undefined,
    cardName: b.accountId ? names.get(String(b.accountId)) : undefined,
    remindDaysBefore: b.remindDaysBefore,
    active: b.active,
    status: billStatus(b),
  }));
}

/* ── What is coming up, across everything ───────────────────────────── */

export interface UpcomingItem {
  kind: "bill" | "emi" | "card" | "owed";
  id: string;
  name: string;
  amount: number;
  dueKey: string;
  days: number;
  /** For money owed: whether you are owed it. */
  direction?: "receivable" | "payable";
  href: string;
}

/** Bills, EMIs, card bills and dues falling within `withinDays` (and anything overdue), soonest first. */
export async function upcoming(userId: Id, withinDays = 14): Promise<UpcomingItem[]> {
  const today = istDateKey();
  const month = today.slice(0, 7);
  const daysTo = (key: string) => Math.round((keyToUtc(key) - keyToUtc(today)) / DAY);
  const [bills, loans, paidLoanIds, cards, owed] = await Promise.all([
    RecurringBill.find({ userId, active: true }).lean(),
    Loan.find({ userId, status: "active" }).lean(),
    Transaction.distinct("link.id", { userId, "link.kind": "loan", date: { $gte: istMonthStart(0) } }),
    computeCardUsage(userId),
    Ledger.find({ userId, status: "open", dueDate: { $exists: true, $ne: null } }).lean(),
  ]);
  const paidLoans = new Set(paidLoanIds.map(String));
  const out: UpcomingItem[] = [];

  for (const b of bills) {
    const s = billStatus(b);
    if (s.state === "paid") continue;
    out.push({ kind: "bill", id: String(b._id), name: b.name, amount: b.amount, dueKey: s.dueKey, days: s.days, href: "/dashboard/bills" });
  }
  for (const l of loans) {
    if (paidLoans.has(String(l._id))) continue;
    const dueKey = dueInMonth(month, l.dueDay);
    out.push({ kind: "emi", id: String(l._id), name: `EMI · ${l.name}`, amount: l.emiAmount, dueKey, days: daysTo(dueKey), href: "/dashboard/loans" });
  }
  for (const c of cards) {
    if (!c.dueDay || c.dueNow <= 0) continue;
    const thisMonth = dueInMonth(month, c.dueDay);
    const dueKey = thisMonth >= today ? thisMonth : dueInMonth(nextMonthKey(month), c.dueDay);
    out.push({ kind: "card", id: c._id, name: `${c.name} bill`, amount: c.dueNow, dueKey, days: daysTo(dueKey), href: "/dashboard/accounts" });
  }
  for (const o of owed) {
    const amount = ledgerOutstanding(o);
    if (amount <= 0) continue;
    const dueKey = istDateKey(new Date(o.dueDate!));
    out.push({
      kind: "owed",
      id: String(o._id),
      name: `${o.direction === "receivable" ? "From" : "To"} ${o.counterpartyName}`,
      amount,
      dueKey,
      days: daysTo(dueKey),
      direction: o.direction,
      href: "/dashboard/owed",
    });
  }
  return out.filter((i) => i.days <= withinDays).sort((a, b) => a.days - b.days || b.amount - a.amount);
}

/** Bills that are due within their reminder window, or overdue: for the nightly message. */
export async function billReminders(userId: Id) {
  const bills = await RecurringBill.find({ userId, active: true }).lean();
  return bills
    .map((b) => ({ b, s: billStatus(b) }))
    .filter(({ b, s }) => s.state !== "paid" && s.days <= b.remindDaysBefore)
    .sort((x, y) => x.s.days - y.s.days)
    .map(({ b, s }) => ({ id: String(b._id), name: b.name, amount: b.amount, days: s.days }));
}

export { istParts };
