/**
 * What an AI connected over MCP can do with a user's money. Every function takes
 * the user's id, already resolved from a verified sign-in, and only ever reads
 * or writes that user's rows.
 *
 * Not a "use server" module: it takes a userId, so it must not be client-callable.
 */
import type mongoose from "mongoose";
import connectToDatabase from "@/lib/db";
import Transaction from "@/lib/models/transaction";
import Account from "@/lib/models/account";
import Loan from "@/lib/models/loan";
import User from "@/lib/models/user";
import { computePeriodSummary } from "@/lib/period-summary";
import { computeCardUsage } from "@/lib/card-usage";
import { computeSpendingInsights } from "@/lib/spending-insights";
import { escapeRegex, getCategoriesForUserId } from "@/lib/categories-store";
import { categoriesForType, findCategory } from "@/lib/categories";
import { findCardByHint } from "@/lib/telegram-cards";
import { istDateKey, istDayStart, istMidnight, istMonthStart, istParts, istRange } from "@/lib/time";
import { loanOutstanding, loanRemainingEmis, nextDueDate, round2 } from "@/lib/finance";
import { recordCardPayment, recordEmiPayment } from "@/lib/links";
import { listBills, markBillPaid, upcoming } from "@/lib/bills";
import { dismissNote, listNotes, saveNote } from "@/lib/ai-notes";
import type { AiNoteKind } from "@/lib/models/ai-note";

type Id = mongoose.Types.ObjectId;

/** Marks an entry as made by an AI, so the user can find and undo it. */
export const AI_TAG = "via-ai";

const MAX_LIST = 100;
const MAX_AMOUNT = 10_000_000;

export class ToolError extends Error {}

/** The Perbudge user behind a verified Clerk sign-in. */
export async function userIdForClerk(clerkId: string): Promise<Id> {
  await connectToDatabase();
  const user = await User.findOne({ clerkId }).select("_id").lean();
  if (!user) throw new ToolError("No Perbudge account for this sign-in yet. Open Perbudge once, then try again.");
  return user._id as Id;
}

const round = (n: number) => round2(n);
const day = (d: Date) => istDateKey(d);

/** "YYYY-MM-DD" bounds for a named period, in India time. */
export function periodRange(period: string): { from: string; to: string } {
  const today = istDateKey();
  const { year } = istParts();
  switch (period) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const y = istDateKey(istDayStart(-1));
      return { from: y, to: y };
    }
    case "last_7_days":
      return { from: istDateKey(istDayStart(-6)), to: today };
    case "last_30_days":
      return { from: istDateKey(istDayStart(-29)), to: today };
    case "last_month":
      return {
        from: istDateKey(istMonthStart(-1)),
        to: istDateKey(new Date(istMonthStart(0).getTime() - 1)),
      };
    case "this_year":
      return { from: `${year}-01-01`, to: today };
    case "this_month":
    default:
      return { from: istDateKey(istMonthStart(0)), to: today };
  }
}

/* ── Reading ─────────────────────────────────────────────────────────── */

export async function listCategories(userId: Id) {
  const cats = await getCategoriesForUserId(userId);
  return {
    expense: categoriesForType(cats, "expense").map((c) => c.label),
    income: categoriesForType(cats, "income").map((c) => c.label),
  };
}

export interface ListArgs {
  from?: string;
  to?: string;
  type?: "income" | "expense" | "transfer";
  category?: string;
  search?: string;
  card?: string;
  limit?: number;
  offset?: number;
}

export async function listTransactions(userId: Id, args: ListArgs) {
  const to = args.to ?? istDateKey();
  const from = args.from ?? istDateKey(istDayStart(-29));
  const range = istRange(from, to);

  const match: Record<string, unknown> = { userId, date: { $gte: range.from, $lte: range.to } };
  if (args.type) match.type = args.type;
  if (args.category) match.category = new RegExp(`^${escapeRegex(args.category.trim())}$`, "i");
  if (args.search) {
    const rx = new RegExp(escapeRegex(args.search.trim()), "i");
    match.$or = [{ note: rx }, { counterparty: rx }];
  }
  if (args.card) {
    const card = await findCardByHint(userId, args.card.trim().toLowerCase());
    if (!card) throw new ToolError(`No credit card matches "${args.card}".`);
    match.accountId = card._id;
  }

  const limit = Math.min(Math.max(Math.floor(args.limit ?? 25), 1), MAX_LIST);
  const offset = Math.max(Math.floor(args.offset ?? 0), 0);

  const [rows, totals, cards] = await Promise.all([
    Transaction.find(match).sort({ date: -1, createdAt: -1 }).skip(offset).limit(limit).lean(),
    Transaction.aggregate([
      { $match: match },
      { $group: { _id: "$type", total: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    Account.find({ userId, type: "credit_card" }).select("name last4").lean(),
  ]);
  const cardName = new Map(cards.map((c) => [String(c._id), c.last4 ? `${c.name} ·${c.last4}` : c.name]));
  const by = (t: string) => totals.find((x) => x._id === t);
  const matching = totals.reduce((n, t) => n + t.count, 0);

  return {
    from,
    to,
    matching,
    returned: rows.length,
    nextOffset: offset + rows.length < matching ? offset + rows.length : null,
    totals: {
      expense: round(by("expense")?.total ?? 0),
      income: round(by("income")?.total ?? 0),
      transfer: round(by("transfer")?.total ?? 0),
    },
    transactions: rows.map((r) => ({
      id: String(r._id),
      date: day(r.date),
      type: r.type,
      amount: r.amount,
      category: r.category,
      note: r.note ?? "",
      ...(r.counterparty ? { counterparty: r.counterparty } : {}),
      paidWith: r.paymentMode === "credit_card" ? (r.accountId ? (cardName.get(String(r.accountId)) ?? "credit card") : "credit card") : "cash/UPI",
      ...(r.tags?.includes(AI_TAG) ? { addedByAi: true } : {}),
    })),
  };
}

export async function getSummary(userId: Id, args: { period?: string; from?: string; to?: string }) {
  const range = args.from && args.to ? { from: args.from, to: args.to } : periodRange(args.period ?? "this_month");
  const s = await computePeriodSummary(userId, range.from, range.to);
  return {
    from: range.from,
    to: range.to,
    days: s.days,
    income: round(s.income),
    expense: round(s.expense),
    net: round(s.net),
    savingsRatePct: s.savingsRate,
    transactions: s.txCount,
    avgSpendPerDay: round(s.avgPerDay),
    previousPeriod: { income: round(s.prev.income), expense: round(s.prev.expense) },
    topCategories: s.categories.slice(0, 12).map((c) => ({ category: c.category, amount: round(c.amount), entries: c.count })),
    incomeSources: s.incomeSources.slice(0, 5),
    byPaymentMode: s.byPaymentMode,
    topPayees: s.payees.slice(0, 8).map((p) => ({ name: p.name, amount: round(p.amount), entries: p.count })),
    biggestExpenses: s.topExpenses.slice(0, 5).map((t) => ({ date: t.dateISO.slice(0, 10), amount: t.amount, note: t.note, category: t.category })),
    owed: s.owed,
  };
}

export async function getBudget(userId: Id) {
  const [user, spent] = await Promise.all([
    User.findById(userId).select("categoryBudgets monthlyIncome monthlyBudget plannedExpenses").lean(),
    Transaction.aggregate([
      { $match: { userId, type: "expense", date: { $gte: istMonthStart(0) } } },
      { $group: { _id: { $toLower: "$category" }, total: { $sum: "$amount" } } },
    ]),
  ]);
  const spentBy = new Map(spent.map((s) => [String(s._id), s.total as number]));
  return {
    month: istDateKey(istMonthStart(0)).slice(0, 7),
    monthlyIncome: user?.monthlyIncome ?? null,
    overallMonthlyCap: user?.monthlyBudget ?? null,
    plannedMonthlyOutflows: (user?.plannedExpenses ?? []).map((p) => ({ label: p.label, amount: p.amount })),
    categoryLimits: (user?.categoryBudgets ?? []).map((b) => {
      const used = spentBy.get(b.category.toLowerCase()) ?? 0;
      return { category: b.category, limit: b.limit, spentThisMonth: round(used), usedPct: b.limit > 0 ? Math.round((used / b.limit) * 100) : null };
    }),
  };
}

export async function getCards(userId: Id) {
  const usage = await computeCardUsage(userId);
  return usage.map((c) => ({
    name: c.name,
    last4: c.last4 ?? null,
    isDefault: c.isDefault,
    creditLimit: c.creditLimit ?? null,
    spentThisCycle: round(c.cycleSpend),
    paidTowardsBillThisCycle: round(c.paidThisCycle),
    stillToPayThisCycle: round(c.dueNow),
    emiBalanceOnCard: round(c.emiOutstanding),
    usedPct: c.utilizationPct ?? null,
    availableCredit: c.availableCredit ?? null,
    overThirtyPct: c.utilizationPct !== undefined && c.utilizationPct >= 30,
    dueInDays: c.dueDay ? Math.round((nextDueDate(c.dueDay).getTime() - Date.now()) / 86_400_000) : null,
    emis: c.emiCount ? { count: c.emiCount, perMonth: c.emiMonthly } : null,
  }));
}

export async function getLoans(userId: Id) {
  const [loans, cards] = await Promise.all([
    Loan.find({ userId }).sort({ status: 1, createdAt: -1 }).lean(),
    Account.find({ userId, type: "credit_card" }).select("name").lean(),
  ]);
  const cardName = new Map(cards.map((c) => [String(c._id), c.name]));
  return loans.map((l) => ({
    name: l.name,
    lender: l.lender ?? null,
    status: l.status,
    emiPerMonth: l.emiAmount,
    emisPaid: l.emisPaid,
    totalEmis: l.tenureMonths,
    emisLeft: loanRemainingEmis(l),
    stillToPay: round(loanOutstanding(l)),
    dueDay: l.dueDay,
    chargedTo: l.accountId ? (cardName.get(String(l.accountId)) ?? "credit card") : "bank debit",
  }));
}

export async function getInsights(userId: Id) {
  const list = await computeSpendingInsights(userId);
  return list.map((i) => ({ tone: i.tone, title: i.title, detail: i.detail }));
}

/* ── Writing ─────────────────────────────────────────────────────────── */

export interface AddArgs {
  amount: number;
  type?: "expense" | "income";
  category: string;
  note: string;
  date?: string;
  card?: string;
  counterparty?: string;
  /** Same key again returns the entry already saved instead of adding another. */
  requestId?: string;
}

export async function addTransaction(userId: Id, args: AddArgs) {
  const amount = round(Number(args.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw new ToolError("Amount must be greater than 0.");
  if (amount > MAX_AMOUNT) throw new ToolError(`Amount is over the ${MAX_AMOUNT.toLocaleString("en-IN")} safety limit. Add it in the app.`);

  const note = (args.note ?? "").trim().slice(0, 200);
  if (!note) throw new ToolError("Add a short description (note).");

  const type = args.type ?? "expense";
  const cats = await getCategoriesForUserId(userId);
  const match = findCategory(categoriesForType(cats, type), args.category ?? "");
  if (!match) {
    const valid = categoriesForType(cats, type).map((c) => c.label);
    throw new ToolError(`No ${type} category "${args.category}". Use one of: ${valid.join(", ")}.`);
  }

  // A calendar day in India time; today's date keeps the current time of day.
  let date = new Date();
  if (args.date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw new ToolError("Date must look like 2026-12-18.");
    const [y, m, d] = args.date.split("-").map(Number);
    date = args.date === istDateKey() ? new Date() : istMidnight(y, m - 1, d);
    if (Number.isNaN(date.getTime())) throw new ToolError("That date isn't valid.");
    const days = Math.abs(date.getTime() - Date.now()) / 86_400_000;
    if (days > 366) throw new ToolError("Date is more than a year away. Check it.");
  }

  let card: Awaited<ReturnType<typeof findCardByHint>> = null;
  if (args.card && type === "expense") {
    card = await findCardByHint(userId, args.card.trim().toLowerCase());
    if (!card) throw new ToolError(`No credit card matches "${args.card}". Use get_cards to see them.`);
  }

  const importKey = args.requestId ? `mcp:${args.requestId.slice(0, 60)}` : undefined;
  if (importKey) {
    const already = await Transaction.findOne({ userId, importKey }).lean();
    if (already) return { saved: false, duplicate: true, id: String(already._id), note: "Already added with this requestId." };
  }

  const tx = await Transaction.create({
    userId,
    amount,
    category: match.label,
    type,
    paymentMode: card ? "credit_card" : "cash",
    accountId: card?._id,
    note,
    counterparty: args.counterparty?.trim().slice(0, 100) || undefined,
    tags: [AI_TAG],
    date,
    isRecurring: false,
    importKey,
  });

  return {
    saved: true,
    id: String(tx._id),
    date: day(tx.date),
    type,
    amount,
    category: match.label,
    note,
    paidWith: card ? `${card.name}${card.last4 ? ` ·${card.last4}` : ""}` : "cash/UPI",
    addedByAi: true,
  };
}

/* ── Linked payments ─────────────────────────────────────────────────── */

/** A loan by name (or part of it). Ambiguous or missing names say so. */
async function loanByName(userId: Id, name: string) {
  const loans = await Loan.find({ userId, status: "active" }).select("name").lean();
  const n = name.trim().toLowerCase();
  const exact = loans.filter((l) => l.name.toLowerCase() === n);
  const hits = exact.length ? exact : loans.filter((l) => l.name.toLowerCase().includes(n));
  if (hits.length === 1) return String(hits[0]._id);
  if (!hits.length) throw new ToolError(`No active loan matches "${name}". Use get_loans to see them.`);
  throw new ToolError(`"${name}" matches more than one loan: ${hits.map((l) => l.name).join(", ")}.`);
}

export async function recordEmi(userId: Id, args: { loan: string; amount?: number; date?: string; requestId?: string; force?: boolean }) {
  const res = await recordEmiPayment(userId, await loanByName(userId, args.loan), args);
  if (!res.ok) throw new ToolError(res.error);
  return { saved: true, transactionId: res.transactionId, amount: res.amount, emisPaid: res.emisPaid, emisLeft: res.emisLeft, addedByAi: false };
}

export async function recordCardBill(userId: Id, args: { card: string; amount?: number; date?: string; requestId?: string }) {
  const card = await findCardByHint(userId, args.card.trim().toLowerCase());
  if (!card) throw new ToolError(`No credit card matches "${args.card}". Use get_cards to see them.`);
  let amount = args.amount;
  if (amount === undefined) {
    const usage = (await computeCardUsage(userId)).find((c) => c._id === String(card._id));
    amount = usage?.dueNow ?? 0;
    if (amount <= 0) throw new ToolError(`Nothing is due on ${card.name} this cycle. Pass an amount to record a payment anyway.`);
  }
  const res = await recordCardPayment(userId, String(card._id), { amount, date: args.date, requestId: args.requestId });
  if (!res.ok) throw new ToolError(res.error);
  return { saved: true, transactionId: res.transactionId, amount: res.amount, card: res.card };
}

/* ── Bills ───────────────────────────────────────────────────────────── */

export async function getBills(userId: Id) {
  const [bills, coming] = await Promise.all([listBills(userId), upcoming(userId, 14)]);
  return {
    bills: bills.map((b) => ({
      name: b.name,
      amount: b.amount,
      dueDay: b.dayOfMonth,
      category: b.category,
      paidWith: b.cardName ?? "cash/UPI",
      active: b.active,
      state: b.status.state,
      nextDue: b.status.dueKey,
      daysToDue: b.status.days,
    })),
    comingUp14Days: coming.map((c) => ({ kind: c.kind, name: c.name, amount: c.amount, due: c.dueKey, days: c.days })),
  };
}

export async function markBill(userId: Id, args: { bill: string; amount?: number; date?: string; requestId?: string; force?: boolean }) {
  const bills = await listBills(userId);
  const n = args.bill.trim().toLowerCase();
  const exact = bills.filter((b) => b.name.toLowerCase() === n);
  const hits = exact.length ? exact : bills.filter((b) => b.name.toLowerCase().includes(n));
  if (!hits.length) throw new ToolError(`No bill matches "${args.bill}". Use get_bills to see them.`);
  if (hits.length > 1) throw new ToolError(`"${args.bill}" matches more than one bill: ${hits.map((b) => b.name).join(", ")}.`);
  const res = await markBillPaid(userId, hits[0].id, args);
  if (!res.ok) throw new ToolError(res.error);
  return { saved: true, transactionId: res.transactionId, amount: res.amount, bill: hits[0].name };
}

/* ── Notes the AI leaves in the app ──────────────────────────────────── */

export async function saveInsight(userId: Id, args: { title: string; body: string; kind?: AiNoteKind; period?: string; requestId?: string }, clientId?: string) {
  const res = await saveNote(userId, { ...args, clientId });
  if (!res.ok) throw new ToolError(res.error);
  return { saved: true, id: res.id, duplicate: res.duplicate ?? false, shownOn: "the Insights page, under 'From your AI'" };
}

export async function savedInsights(userId: Id, limit?: number) {
  return (await listNotes(userId, limit ?? 20)).map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, period: n.period ?? null, savedOn: n.createdAt.slice(0, 10) }));
}

export async function removeInsight(userId: Id, id: string) {
  if (!(await dismissNote(userId, id))) throw new ToolError("No saved note with that id.");
  return { removed: true };
}
