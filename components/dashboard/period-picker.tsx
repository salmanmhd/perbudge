"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MonthPicker } from "@/components/ui/month-picker";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { usePendingNav } from "@/components/dashboard/pending-nav";
import { ChevronLeft, ChevronRight } from "lucide-react";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const PERIOD_KEYS = ["month", "year", "view", "from", "to", "page"];
const MODES = [
  { mode: "month", label: "Month" },
  { mode: "year", label: "Year" },
  { mode: "all", label: "All time" },
] as const;

/** Month | Year | All time, arrows to step through them, and a custom range. */
export function PeriodPicker({
  mode,
  month,
  year,
  from,
  to,
}: {
  mode: "month" | "year" | "all" | "range";
  month: string;
  year: string;
  from: string;
  to: string;
}) {
  const nav = usePendingNav();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [y, m] = month.split("-").map(Number);
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const inRange = mode === "range";
  const thisYear = String(now.getFullYear());

  /** Navigate with a new period, keeping other filters (type, search, categories). */
  const go = (period: Record<string, string>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const k of PERIOD_KEYS) params.delete(k);
    for (const [k, v] of Object.entries(period)) params.set(k, v);
    const qs = params.toString();
    nav.push(qs ? `${pathname}?${qs}` : pathname);
  };
  const shiftMonth = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    go({ month: `${d.getFullYear()}-${pad(d.getMonth() + 1)}` });
  };
  const byYear = mode === "year";
  const atLatest = byYear ? year >= thisYear : month >= thisMonth;
  const step = (delta: number) => (byYear ? go({ year: String(Number(year) + delta) }) : shiftMonth(delta));
  const choose = (next: (typeof MODES)[number]["mode"]) => {
    if (next === "month") go({});
    else if (next === "all") go({ view: "all" });
    // The year of the month being looked at.
    else go({ year: mode === "month" ? month.slice(0, 4) : thisYear });
  };
  const daysBack = (n: number) => {
    const start = new Date();
    start.setDate(start.getDate() - (n - 1));
    return ymd(start);
  };
  const today = ymd(now);
  const presets = [
    { label: "Last 7 days", from: daysBack(7), to: today },
    { label: "Last 30 days", from: daysBack(30), to: today },
    { label: "Last 90 days", from: daysBack(90), to: today },
    { label: "Last 12 months", from: daysBack(365), to: today },
    { label: "This year", from: `${now.getFullYear()}-01-01`, to: today },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex rounded-full bg-muted p-1 text-xs font-medium">
        {MODES.map((m) => (
          <button
            key={m.mode}
            type="button"
            aria-pressed={mode === m.mode}
            onClick={() => choose(m.mode)}
            className={`rounded-full px-3 py-1.5 transition-colors ${
              mode === m.mode ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {(mode === "month" || byYear) && (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            aria-label={byYear ? "Previous year" : "Previous month"}
            onClick={() => step(-1)}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          {byYear ? (
            <span className="min-w-14 text-center text-sm font-medium">{year}</span>
          ) : (
            <MonthPicker value={month} max={thisMonth} onChange={(v) => go({ month: v })} />
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            aria-label={byYear ? "Next year" : "Next month"}
            disabled={atLatest}
            onClick={() => step(1)}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      <DateRangePicker
        key={inRange ? `${from}_${to}` : "none"}
        from={inRange ? from : undefined}
        to={inRange ? to : undefined}
        onChange={(f, t) => go({ from: f, to: t })}
        placeholder="Custom range"
        presets={presets}
        active={inRange}
        disableFuture
      />
    </div>
  );
}
