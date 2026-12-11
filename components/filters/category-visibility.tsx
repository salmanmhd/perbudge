"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { usePendingNav } from "@/components/dashboard/pending-nav";
import { Button } from "@/components/ui/button";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { useCategories } from "@/components/categories/categories-provider";
import { CategoryIcon } from "@/components/category-icon";
import { HIDE_PARAM, HIDE_STORAGE_KEY, parseHidden } from "@/lib/hidden-categories";
import { SlidersHorizontal } from "lucide-react";

/**
 * Pick categories to hide from a list. The choice lives in the `hide` URL param
 * and is remembered in this browser, so it carries over between Transactions
 * and Summary.
 */
export function CategoryVisibility() {
  const router = usePendingNav();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const categories = useCategories();
  const hidden = parseHidden(searchParams.get(HIDE_PARAM));
  const [draft, setDraft] = useState<string[]>(hidden);

  const apply = (next: string[]) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next.length) params.set(HIDE_PARAM, next.join(","));
    else params.delete(HIDE_PARAM);
    params.delete("page");
    try {
      localStorage.setItem(HIDE_STORAGE_KEY, next.join(","));
    } catch {
      /* ignore */
    }
    router.push(`${pathname}?${params.toString()}`);
  };

  // Bring back the remembered choice when arriving without one in the URL.
  useEffect(() => {
    if (searchParams.has(HIDE_PARAM)) return;
    let saved: string[] = [];
    try {
      saved = parseHidden(localStorage.getItem(HIDE_STORAGE_KEY));
    } catch {
      return;
    }
    if (saved.length) {
      const params = new URLSearchParams(searchParams.toString());
      params.set(HIDE_PARAM, saved.join(","));
      router.push(`${pathname}?${params.toString()}`, { replace: true });
    }
  }, [pathname, router, searchParams]);

  const names = [...new Set(categories.map((c) => c.label.toLowerCase()))];
  // Keep hidden names that are no longer categories visible so they can be un-hidden.
  for (const h of hidden) if (!names.includes(h)) names.push(h);

  return (
    <ResponsiveModal
      title="Categories"
      description="Untick a category to leave it out of the list and the totals."
      trigger={
        <Button
          variant={hidden.length ? "default" : "outline"}
          size="sm"
          className="rounded-full text-xs h-8 gap-1.5"
          onClick={() => setDraft(hidden)}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {hidden.length ? `Categories · ${hidden.length} hidden` : "Categories"}
        </Button>
      }
    >
      {(close) => (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 max-h-[50vh] overflow-y-auto pr-1">
            {names.map((n) => {
              const shown = !draft.includes(n);
              const label = categories.find((c) => c.label.toLowerCase() === n)?.label ?? n;
              return (
                <label
                  key={n}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm cursor-pointer transition-opacity ${
                    shown ? "border-border/60" : "border-dashed opacity-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={shown}
                    onChange={(e) =>
                      setDraft((d) => (e.target.checked ? d.filter((x) => x !== n) : [...d, n]))
                    }
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                  <CategoryIcon name={n} colored className="h-4 w-4 shrink-0" />
                  <span className="truncate capitalize">{label}</span>
                </label>
              );
            })}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setDraft([])}>
              Show all
            </Button>
            <Button
              className="flex-1"
              onClick={() => {
                apply(draft);
                close();
              }}
            >
              Apply
            </Button>
          </div>
        </div>
      )}
    </ResponsiveModal>
  );
}
