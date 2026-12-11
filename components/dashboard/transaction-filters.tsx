"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { usePendingNav } from "@/components/dashboard/pending-nav";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { CategoryVisibility } from "@/components/filters/category-visibility";

const typeFilters = [
  { value: "all", label: "All" },
  { value: "income", label: "Income" },
  { value: "expense", label: "Expense" },
  { value: "transfer", label: "Transfer" },
];

export function TransactionFilters() {
  const router = usePendingNav();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentType = searchParams.get("type") || "all";
  const currentSearch = searchParams.get("search") || "";
  const [search, setSearch] = useState(currentSearch);
  // Follow the URL when the search is changed elsewhere (e.g. the results chip).
  const [urlSearch, setUrlSearch] = useState(currentSearch);
  if (urlSearch !== currentSearch) {
    setUrlSearch(currentSearch);
    // Only a cleared search is applied, so typing ahead is never overwritten.
    if (currentSearch === "") setSearch("");
  }

  const applyFilter = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value && value !== "all") {
      params.set(key, value);
    } else {
      params.delete(key);
    }
    params.delete("page"); // reset page on filter change
    router.push(`${pathname}?${params.toString()}`);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    applyFilter("search", search);
  };

  // Search as you type (after a short pause).
  useEffect(() => {
    const q = search.trim();
    if (q === currentSearch) return;
    const t = setTimeout(() => applyFilter("search", q), 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const clearSearch = () => {
    setSearch("");
    applyFilter("search", "");
  };

  return (
    <div className="flex flex-col sm:flex-row gap-3">
      {/* Type filter pills */}
      <div className="flex flex-wrap gap-1.5">
        {typeFilters.map((f) => (
          <Button
            key={f.value}
            variant={currentType === f.value ? "default" : "outline"}
            size="sm"
            className="rounded-full text-xs h-8"
            onClick={() => applyFilter("type", f.value)}
          >
            {f.label}
          </Button>
        ))}
        <CategoryVisibility />
      </div>

      {/* Search */}
      <form onSubmit={handleSearchSubmit} className="sm:ml-auto w-full sm:w-auto" role="search">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search e.g. milk, Rahul, petrol"
            aria-label="Search transactions"
            className="h-9 w-full sm:w-[280px] rounded-full pl-9 pr-9 text-sm [&::-webkit-search-cancel-button]:hidden"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={clearSearch}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
