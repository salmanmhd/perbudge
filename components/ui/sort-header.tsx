"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Sort {
  key: string;
  dir: "asc" | "desc";
}

/** A `<th>` that sorts its column when clicked. */
export function SortHeader({
  column,
  sort,
  onSort,
  align = "left",
  className,
  children,
}: {
  column: string;
  sort: Sort | null;
  onSort: (column: string) => void;
  align?: "left" | "right";
  className?: string;
  children: React.ReactNode;
}) {
  const dir = sort?.key === column ? sort.dir : null;
  const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <th
      aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"}
      className={cn("h-10 px-2 align-middle font-medium whitespace-nowrap", align === "right" ? "text-right" : "text-left", className)}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={cn(
          "inline-flex items-center gap-1 rounded-sm cursor-pointer hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 outline-none",
          align === "right" && "flex-row-reverse",
          dir && "text-foreground"
        )}
      >
        {children}
        <Icon className={cn("h-3 w-3", !dir && "opacity-40")} aria-hidden />
      </button>
    </th>
  );
}

type Value = string | number | undefined | null;

/**
 * Sorting for tables that hold all their rows. Clicking a column goes
 * ascending, descending, then back to the original order.
 */
export function useSort<T>(rows: T[], columns: Record<string, (row: T) => Value>) {
  const [sort, setSort] = useState<Sort | null>(null);

  const toggle = (key: string) =>
    setSort((s) => (s?.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null));

  let sorted = rows;
  const read = sort && columns[sort.key];
  if (sort && read) {
    const sign = sort.dir === "asc" ? 1 : -1;
    sorted = [...rows].sort((a, b) => {
      const x = read(a);
      const y = read(b);
      // Empty cells stay at the bottom in both directions.
      const xEmpty = x === undefined || x === null || x === "";
      const yEmpty = y === undefined || y === null || y === "";
      if (xEmpty || yEmpty) return Number(xEmpty) - Number(yEmpty);
      return typeof x === "number" && typeof y === "number"
        ? (x - y) * sign
        : String(x).localeCompare(String(y), "en", { numeric: true, sensitivity: "base" }) * sign;
    });
  }
  return { sorted, sort, toggle };
}
