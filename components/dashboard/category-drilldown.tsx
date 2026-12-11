"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { usePendingNav } from "@/components/dashboard/pending-nav";

export const CATEGORY_PARAM = "cat";

/** Clicking a category row filters the transaction list to it (click again to clear). */
export function CategoryDrilldown({
  category,
  children,
}: {
  category: string;
  children: React.ReactNode;
}) {
  const nav = usePendingNav();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const active = searchParams.get(CATEGORY_PARAM)?.toLowerCase() === category.toLowerCase();

  return (
    <button
      type="button"
      aria-pressed={active}
      title={active ? "Show all categories" : `Show only ${category}`}
      onClick={() => {
        const params = new URLSearchParams(searchParams.toString());
        if (active) params.delete(CATEGORY_PARAM);
        else params.set(CATEGORY_PARAM, category);
        params.delete("page");
        nav.push(`${pathname}?${params.toString()}#all-transactions`);
        document.getElementById("all-transactions")?.scrollIntoView({ behavior: "smooth" });
      }}
      className={`block w-full text-left space-y-1 rounded-xl -mx-2 px-2 py-1.5 transition-colors hover:bg-muted/60 ${
        active ? "bg-primary/10 ring-1 ring-primary/30" : ""
      }`}
    >
      {children}
    </button>
  );
}
