"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { usePendingNav } from "@/components/dashboard/pending-nav";
import { CATEGORY_PARAM } from "@/components/dashboard/category-drilldown";
import { formatINR } from "@/lib/finance";
import { X } from "lucide-react";

/** Shows what the list is filtered to, with the count and totals of the matches. */
export function ResultsBar({
  count,
  income,
  expense,
  search,
  category,
  upload,
}: {
  count: number;
  income: number;
  expense: number;
  search?: string;
  category?: string;
  upload?: boolean;
}) {
  const nav = usePendingNav();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  if (!search && !category && !upload) return null;

  const clear = (key: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete(key);
    params.delete("page");
    nav.push(`${pathname}?${params.toString()}`);
  };

  return (
    <div className="rounded-3xl border border-primary/20 bg-primary/5 p-4 flex flex-wrap items-center gap-x-6 gap-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {search && (
          <Chip label={`“${search}”`} onClear={() => clear("search")} />
        )}
        {upload && <Chip label="One upload" onClear={() => clear("batch")} />}
        {category && <Chip label={category} onClear={() => clear(CATEGORY_PARAM)} />}
        <span className="text-muted-foreground">
          {count} {count === 1 ? "transaction" : "transactions"}
        </span>
      </div>
      <div className="flex gap-5 sm:ml-auto">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">Spent</p>
          <p className="font-mono font-bold text-lg">{formatINR(expense)}</p>
        </div>
        {income > 0 && (
          <div>
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">Income</p>
            <p className="font-mono font-bold text-lg text-emerald-600 dark:text-emerald-500">
              {formatINR(income)}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function Chip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-background border border-border/60 pl-3 pr-1 py-0.5 font-medium capitalize">
      {label}
      <button
        type="button"
        aria-label={`Remove ${label} filter`}
        onClick={onClear}
        className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}
