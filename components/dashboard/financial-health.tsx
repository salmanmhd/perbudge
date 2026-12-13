"use client";

import { useState, useEffect, useCallback } from "react";
import { analyzeFinances } from "@/app/actions/chat";
import type { Finding } from "@/lib/ai/findings";
import { ChevronDown, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

const DOT = { urgent: "bg-destructive", watch: "bg-amber-500", good: "bg-emerald-500" } as const;
const ORDER = { urgent: 0, watch: 1, good: 2 };
const FIRST = 3;

/** The AI's findings as a short to-do list: titles only, details on demand. */
export function FinancialHealth() {
  const [issues, setIssues] = useState<Finding[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Which finding is open; the most pressing one starts open.
  const [open, setOpen] = useState<number | null>(0);
  const [showAll, setShowAll] = useState(false);

  // Applies a result; only ever called from a promise callback.
  const apply = useCallback((res: Awaited<ReturnType<typeof analyzeFinances>>) => {
    if (res.success) {
      setIssues([...res.issues].sort((a, b) => ORDER[a.level] - ORDER[b.level]));
      setOpen(0);
    } else {
      setError(res.error || "Analysis failed.");
    }
    setLoading(false);
  }, []);

  /** Manual re-run (button): show the spinner, then load. */
  const run = useCallback(() => {
    setLoading(true);
    setError(null);
    return analyzeFinances(true).then(apply);
  }, [apply]);

  useEffect(() => {
    let cancelled = false;
    analyzeFinances().then((res) => {
      if (!cancelled) apply(res);
    });
    return () => {
      cancelled = true;
    };
  }, [apply]);

  const shown = showAll ? (issues ?? []) : (issues ?? []).slice(0, FIRST);
  const hidden = (issues?.length ?? 0) - shown.length;

  return (
    <section className="translucent-surface p-2">
      <div className="flex items-center justify-between gap-3 px-3 pt-2 pb-1">
        <h2 className="text-base font-medium">What to do</h2>
        <button
          type="button"
          onClick={run}
          disabled={loading}
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Analysing…" : "Re-run"}
        </button>
      </div>

      {loading && (
        <div className="space-y-2 p-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      )}

      {!loading && error && <p className="p-4 text-sm text-muted-foreground">{error}</p>}

      {!loading && !error && issues?.length === 0 && (
        <p className="p-4 text-sm text-muted-foreground">
          Not enough to analyse yet. Log some transactions and set your income on the Budget page.
        </p>
      )}

      {!loading && !error && (
        <ul>
          {shown.map((issue, i) => (
            <li key={i} className={cn("rounded-2xl", open === i && "bg-muted/70")}>
              <button
                type="button"
                aria-expanded={open === i}
                onClick={() => setOpen(open === i ? null : i)}
                className="flex w-full items-center gap-3 px-3 py-3 text-left"
              >
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[issue.level] ?? DOT.watch}`} />
                <span className="min-w-0 flex-1 text-sm font-medium">{issue.title}</span>
                <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open === i && "rotate-180")} />
              </button>
              {open === i && (
                <div className="space-y-2 pr-4 pb-4 pl-8.5 text-sm leading-relaxed">
                  <p className="text-muted-foreground">{issue.detail}</p>
                  <p>
                    <span className="font-medium text-primary">Do this: </span>
                    {issue.action}
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {!loading && !error && (issues?.length ?? 0) > FIRST && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="w-full rounded-2xl py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          {showAll ? "Show less" : `Show ${hidden} more`}
        </button>
      )}
    </section>
  );
}
