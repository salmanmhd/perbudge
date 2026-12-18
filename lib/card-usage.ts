/**
 * How much of each credit card's limit is in use. One place, so the Accounts
 * page, Insights, Telegram and the add form all agree.
 *
 * Not a "use server" module: it takes a userId, so it must not be client-callable.
 */
import type mongoose from "mongoose";
import Account from "@/lib/models/account";
import Transaction from "@/lib/models/transaction";
import Loan from "@/lib/models/loan";
import { loanOutstanding, round2 } from "@/lib/finance";
import { istDateKey } from "@/lib/time";
import { CARD_LIMIT_PCT, CARD_NEAR_PCT } from "@/lib/card-limits";

export { CARD_LIMIT_PCT, CARD_NEAR_PCT };

export interface CardUsage {
  _id: string;
  name: string;
  last4?: string;
  isDefault: boolean;
  creditLimit?: number;
  billingCycleDay?: number;
  dueDay?: number;
  /** The day this cycle began (statement date), YYYY-MM-DD India time. */
  cycleStartKey: string;
  /** Spent since the statement date. */
  cycleSpend: number;
  /** Paid towards the card's bill since the statement date. */
  paidThisCycle: number;
  /** What is still owed from this cycle's spending: spend minus payments. */
  dueNow: number;
  emiMonthly?: number;
  emiCount?: number;
  /** What is still to pay on EMIs charged to the card. It holds the limit like spending. */
  emiOutstanding: number;
  /** dueNow + emiOutstanding: what is holding the limit. */
  used: number;
  utilizationPct?: number;
  availableCredit?: number;
}

/** Start of the current billing cycle given a billing day-of-month. */
export function billingCycleStart(billingDay: number, now = new Date()): Date {
  const y = now.getFullYear();
  const m = now.getMonth();
  const clampedDay = Math.min(billingDay, new Date(y, m + 1, 0).getDate());
  const thisCycle = new Date(y, m, clampedDay);
  if (now >= thisCycle) return thisCycle;
  const prevClamped = Math.min(billingDay, new Date(y, m, 0).getDate());
  return new Date(y, m - 1, prevClamped);
}

export async function computeCardUsage(userId: mongoose.Types.ObjectId | string): Promise<CardUsage[]> {
  const cards = await Account.find({ userId, type: "credit_card", archived: false })
    .sort({ isDefault: -1, createdAt: 1 })
    .lean();
  if (!cards.length) return [];

  // Spending on a credit card with no card chosen belongs to the default card,
  // or the oldest one. Counting it on every card showed one purchase N times.
  const fallbackId = String(cards[0]._id);

  const loans = await Loan.find({
    userId,
    status: "active",
    accountId: { $in: cards.map((c) => c._id) },
  }).lean();

  return Promise.all(
    cards.map(async (card): Promise<CardUsage> => {
      const cycleStart = card.billingCycleDay
        ? billingCycleStart(card.billingCycleDay)
        : new Date(new Date().getFullYear(), new Date().getMonth(), 1);

      const [[spend], [paid]] = await Promise.all([
        Transaction.aggregate([
        {
          $match: {
            userId,
            type: "expense",
            date: { $gte: cycleStart },
            $or: [
              { accountId: card._id },
              ...(String(card._id) === fallbackId
                ? [{ accountId: { $exists: false }, paymentMode: "credit_card" }]
                : []),
            ],
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
        Transaction.aggregate([
          {
            $match: {
              userId,
              type: "transfer",
              "link.kind": "card_bill",
              "link.id": card._id,
              date: { $gte: cycleStart },
            },
          },
          { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
      ]);

      // An EMI on a card holds the whole balance still to pay against the limit.
      const emis = loans.filter((l) => String(l.accountId) === String(card._id));
      const emiOutstanding = round2(emis.reduce((sum, l) => sum + loanOutstanding(l), 0));
      const cycleSpend = spend?.total || 0;
      const paidThisCycle = paid?.total || 0;
      const dueNow = Math.max(0, round2(cycleSpend - paidThisCycle));
      const used = dueNow + emiOutstanding;
      const limit = card.creditLimit && card.creditLimit > 0 ? card.creditLimit : undefined;

      return {
        _id: String(card._id),
        name: card.name,
        last4: card.last4,
        isDefault: card.isDefault,
        creditLimit: card.creditLimit,
        billingCycleDay: card.billingCycleDay,
        dueDay: card.dueDay,
        cycleStartKey: istDateKey(cycleStart),
        cycleSpend,
        paidThisCycle: round2(paidThisCycle),
        dueNow,
        ...(emis.length
          ? { emiMonthly: round2(emis.reduce((sum, l) => sum + l.emiAmount, 0)), emiCount: emis.length }
          : {}),
        emiOutstanding,
        used,
        utilizationPct: limit ? Math.round((used / limit) * 100) : undefined,
        availableCredit: limit ? Math.max(0, round2(limit - used)) : undefined,
      };
    })
  );
}

/** Cards at or past the line, most used first. */
export function cardsNearLimit(usage: CardUsage[], from = CARD_NEAR_PCT): CardUsage[] {
  return usage
    .filter((c) => c.utilizationPct !== undefined && c.utilizationPct >= from)
    .sort((a, b) => (b.utilizationPct ?? 0) - (a.utilizationPct ?? 0));
}
