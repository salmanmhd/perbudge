/** Columns the transaction list can be sorted by. Shared by page and query. */
export const TRANSACTION_SORTS = {
  date: "date",
  description: "note",
  category: "category",
  counterparty: "counterparty",
  type: "type",
  amount: "amount",
} as const;

export type TransactionSortKey = keyof typeof TRANSACTION_SORTS;

export interface TransactionSort {
  key: TransactionSortKey;
  dir: "asc" | "desc";
}

export const DEFAULT_TRANSACTION_SORT: TransactionSort = { key: "date", dir: "desc" };

/** Reads the URL parameters, ignoring anything that isn't a known column. */
export function parseTransactionSort(sort?: string, dir?: string): TransactionSort {
  if (!sort || !Object.hasOwn(TRANSACTION_SORTS, sort)) return DEFAULT_TRANSACTION_SORT;
  return { key: sort as TransactionSortKey, dir: dir === "asc" ? "asc" : "desc" };
}
