"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Trash2, ChevronLeft, ChevronRight, CreditCard, Link2 } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { SwipeRow } from "@/components/dashboard/swipe-row";
import { deleteTransaction } from "@/lib/actions/transaction-list";
import { usePathname, useRouter } from "next/navigation";
import { usePendingNav } from "@/components/dashboard/pending-nav";
import { EditTransactionDialog } from "@/components/transactions/edit-transaction-dialog";
import { TRANSACTION_SORTS, type TransactionSort } from "@/lib/transaction-sort";
import { useCategories } from "@/components/categories/categories-provider";
import { findCategory, UNCATEGORIZED } from "@/lib/categories";
import { displayTitle } from "@/lib/display-title";
import { formatINR } from "@/lib/finance";
import { cn } from "@/lib/utils";

interface Transaction {
  _id: string;
  amount: number;
  category: string;
  type: "income" | "expense" | "transfer";
  paymentMode?: "cash" | "credit_card";
  accountId?: string;
  link?: { kind: string; id: string };
  linkLabel?: string;
  note?: string;
  counterparty?: string;
  date: string;
  isRecurring: boolean;
}

interface TransactionTableProps {
  transactions: Transaction[];
  total: number;
  totalPages: number;
  currentPage: number;
  sort: TransactionSort;
}

/** Matches the page size the transactions page asks for. */
const PAGE_SIZE = 25;

const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "long", year: "numeric" });
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function sortName(key: string, dir: "asc" | "desc") {
  if (key === "date") return dir === "asc" ? "Oldest first" : "Newest first";
  if (key === "amount") return dir === "asc" ? "Lowest amount" : "Highest amount";
  const label = key === "counterparty" ? "Paid to / from" : key.charAt(0).toUpperCase() + key.slice(1);
  return `${label} ${dir === "asc" ? "A to Z" : "Z to A"}`;
}

export function TransactionTable({ transactions, total, totalPages, currentPage, sort }: TransactionTableProps) {
  const router = useRouter();
  const pathname = usePathname();
  const nav = usePendingNav();
  const categories = useCategories();
  const [isPending, startTransition] = useTransition();
  // On phones the actions appear for the row that was swiped or tapped.
  const [openId, setOpenId] = useState<string | null>(null);

  const handleDelete = (id: string) => {
    if (!confirm("Delete this transaction?")) return;
    startTransition(async () => {
      await deleteTransaction(id);
      router.refresh();
    });
  };

  const go = (changes: Record<string, string | null>) => {
    const params = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) params.delete(k);
      else params.set(k, v);
    }
    nav.push(`${pathname}?${params.toString()}`);
  };

  if (!transactions.length) {
    return (
      <div className="translucent-surface flex flex-col items-center justify-center py-16 text-center">
        <p className="text-lg text-muted-foreground">No transactions found</p>
        <p className="mt-1 text-sm text-muted-foreground">Start by adding your first income or expense.</p>
        <Button className="mt-4" onClick={() => router.push("/dashboard/add")}>
          Add Transaction
        </Button>
      </div>
    );
  }

  // Sorted by date, the list reads as days; otherwise it's one flat list.
  const byDay = sort.key === "date";
  const groups: { label: string; items: Transaction[] }[] = [];
  for (const tx of transactions) {
    const label = byDay ? dayLabel(tx.date) : "";
    const last = groups.at(-1);
    if (last && last.label === label) last.items.push(tx);
    else groups.push({ label, items: [tx] });
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
        <span id="sort-label">Sort by</span>
        <Select
          value={`${sort.key}:${sort.dir}`}
          onValueChange={(v) => {
            const [key, dir] = v.split(":");
            go({ sort: key, dir, page: null });
          }}
        >
          <SelectTrigger
            size="sm"
            aria-labelledby="sort-label"
            className="w-auto rounded-full bg-card px-3 text-foreground"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {Object.keys(TRANSACTION_SORTS).flatMap((key) =>
              (["desc", "asc"] as const).map((dir) => (
                <SelectItem key={`${key}:${dir}`} value={`${key}:${dir}`}>
                  {sortName(key, dir)}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      </div>

      {groups.map((group, g) => {
        // A day cut off by paging has no honest total, so it shows none.
        const partial = (g === 0 && currentPage > 1) || (g === groups.length - 1 && currentPage < totalPages);
        const spent = group.items.reduce((s, t) => (t.type === "expense" ? s + t.amount : s), 0);
        return (
          <section key={`${group.label}-${g}`} className="translucent-surface p-2">
            {byDay && (
              <div className="flex items-baseline justify-between gap-3 px-3 pt-1.5 pb-1 text-xs text-muted-foreground">
                <h3 className="font-medium">{group.label}</h3>
                {!partial && spent > 0 && <span className="font-mono">{formatINR(Math.round(spent))} spent</span>}
              </div>
            )}
            <ul>
              {group.items.map((tx) => {
                const color = findCategory(categories, tx.category)?.color || "var(--muted-foreground)";
                const open = openId === tx._id;
                // With the name as the title, the other column keeps the bank text.
                const title = displayTitle(tx.note, tx.counterparty);
                const named = title !== (tx.note ?? "");
                const other = named ? tx.note : tx.counterparty;
                const actions = (
                  <>
                    <EditTransactionDialog tx={tx} compact />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      onClick={() => handleDelete(tx._id)}
                      disabled={isPending}
                      aria-label="Delete transaction"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </>
                );
                return (
                  <li key={tx._id}>
                    <SwipeRow
                      open={open}
                      onOpenChange={(next) => setOpenId(next ? tx._id : null)}
                      actions={actions}
                      className={cn("group rounded-2xl transition-colors hover:bg-muted/60", open && "bg-muted/60")}
                    >
                    <div
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 md:grid-cols-[minmax(0,26rem)_8rem_minmax(0,1fr)_auto] md:gap-5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                          style={{ background: `color-mix(in oklch, ${color} 16%, transparent)` }}
                        >
                          <CategoryIcon name={tx.category} colored className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium" title={tx.note || tx.category}>
                            {title || tx.category}
                          </p>
                          <p className="truncate text-xs text-muted-foreground capitalize">
                            {tx.category === UNCATEGORIZED && (
                              <span className="mr-1.5 rounded-full border border-dashed border-muted-foreground/60 px-1.5 normal-case">
                                {UNCATEGORIZED}
                              </span>
                            )}
                            {[
                              tx.category !== UNCATEGORIZED && tx.category,
                              !byDay && shortDate(tx.date),
                              tx.type === "transfer" && "transfer",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                            {/* Phones have no third column */}
                            {!named && tx.counterparty && <span className="md:hidden"> · {tx.counterparty}</span>}
                            {tx.linkLabel && <span className="md:hidden normal-case text-primary"> · {tx.linkLabel}</span>}
                          </p>
                        </div>
                      </div>

                      <p
                        className={cn(
                          "text-right font-mono text-sm font-semibold",
                          tx.type === "income" && "text-emerald-600 dark:text-emerald-300"
                        )}
                      >
                        {tx.type === "income" ? "+" : ""}
                        {formatINR(tx.amount)}
                      </p>

                      <p className="hidden min-w-0 items-center gap-2 text-xs text-muted-foreground md:flex">
                        {tx.linkLabel && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-primary">
                            <Link2 className="h-3 w-3" /> {tx.linkLabel}
                          </span>
                        )}
                        {tx.paymentMode === "credit_card" && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5">
                            <CreditCard className="h-3 w-3" /> Card
                          </span>
                        )}
                        <span className="truncate" title={other}>{other}</span>
                      </p>

                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="hidden gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 md:flex"
                      >
                        {actions}
                      </div>
                    </div>
                    </SwipeRow>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {totalPages > 1 && (
        <div className="flex items-center justify-between py-2">
          <p className="text-sm text-muted-foreground">
            Showing {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, total)} of {total}
          </p>
          <div className="flex gap-1">
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 rounded-full"
              aria-label="Previous page"
              disabled={currentPage <= 1}
              onClick={() => go({ page: String(currentPage - 1) })}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 rounded-full"
              aria-label="Next page"
              disabled={currentPage >= totalPages}
              onClick={() => go({ page: String(currentPage + 1) })}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
