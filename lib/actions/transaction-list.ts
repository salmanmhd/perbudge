"use server";

import { ensureUserInDb } from "./dashboard-data";
import mongoose from "mongoose";
import Transaction, { type ITransaction } from "@/lib/models/transaction";
import { hiddenRegexes } from "@/lib/hidden-categories";
import { DEFAULT_TRANSACTION_SORT, TRANSACTION_SORTS, type TransactionSort } from "@/lib/transaction-sort";

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function getAllTransactions(filters?: {
  type?: string;
  category?: string;
  search?: string;
  page?: number;
  limit?: number;
  /** Exact category (case-insensitive), e.g. from "Where it went". */
  categoryExact?: string;
  /** Lowercase category names to leave out. */
  hide?: string[];
  /** Inclusive date window. */
  from?: Date;
  to?: Date;
  sort?: TransactionSort;
  /** Only what one bulk upload added. */
  batch?: string;
}) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { transactions: [], total: 0, totals: { income: 0, expense: 0 } };

  const page = filters?.page || 1;
  const limit = filters?.limit || 20;
  const skip = (page - 1) * limit;

  const query: mongoose.QueryFilter<ITransaction> = { userId: userObjectId };

  if (filters?.batch && mongoose.Types.ObjectId.isValid(filters.batch)) {
    // Cast here: the same query feeds aggregate(), which doesn't cast.
    query.importBatchId = new mongoose.Types.ObjectId(filters.batch);
  }

  if (filters?.type && filters.type !== "all") {
    query.type = filters.type as ITransaction["type"];
  }
  if (filters?.category) {
    query.category = { $regex: escapeRegex(filters.category), $options: "i" };
  }
  const and: mongoose.QueryFilter<ITransaction>[] = [];
  if (filters?.categoryExact) {
    and.push({ category: { $in: hiddenRegexes([filters.categoryExact]) } });
  }
  if (filters?.hide?.length) {
    and.push({ category: { $nin: hiddenRegexes(filters.hide) } });
  }
  if (filters?.from || filters?.to) {
    query.date = {
      ...(filters.from ? { $gte: filters.from } : {}),
      ...(filters.to ? { $lte: filters.to } : {}),
    };
  }
  if (and.length) query.$and = and;
  if (filters?.search) {
    const term = { $regex: escapeRegex(filters.search), $options: "i" };
    query.$or = [{ category: term }, { counterparty: term }, { note: term }];
  }

  const { key, dir } = filters?.sort ?? DEFAULT_TRANSACTION_SORT;
  const order = dir === "asc" ? 1 : -1;
  // Date, then id, breaks ties so rows never jump between pages.
  const sortBy: Record<string, 1 | -1> = { [TRANSACTION_SORTS[key]]: order };
  if (key !== "date") sortBy.date = -1;
  sortBy._id = -1;

  const [transactions, total, sums] = await Promise.all([
    Transaction.find(query)
      // Case-insensitive, so "chai" and "Chai" sit together.
      .collation({ locale: "en", strength: 2 })
      .sort(sortBy)
      .skip(skip)
      .limit(limit)
      .lean(),
    Transaction.countDocuments(query),
    Transaction.aggregate<{ _id: string; total: number }>([
      { $match: query },
      { $group: { _id: "$type", total: { $sum: "$amount" } } },
    ]),
  ]);
  const totals = { income: 0, expense: 0 };
  for (const r of sums) {
    if (r._id === "income") totals.income = r.total;
    if (r._id === "expense") totals.expense = r.total;
  }

  return {
    transactions: JSON.parse(JSON.stringify(transactions)),
    total,
    totals,
    totalPages: Math.ceil(total / limit),
    currentPage: page,
  };
}

export async function deleteTransaction(transactionId: string) {
  const userObjectId = await ensureUserInDb();
  if (!userObjectId) return { success: false, error: "Unauthorized" };

  const tx = await Transaction.findOne({ _id: transactionId, userId: userObjectId });
  if (!tx) return { success: false, error: "Transaction not found" };

  await Transaction.deleteOne({ _id: transactionId, userId: userObjectId });

  const { revalidatePath } = await import("next/cache");
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/transactions");

  return { success: true };
}
