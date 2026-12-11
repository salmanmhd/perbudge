"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MonthPicker } from "@/components/ui/month-picker";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { usePendingNav } from "@/components/dashboard/pending-nav";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const PERIOD_KEYS = ["month", "from", "to", "page"];

/** One compact row: ‹ Month › · Custom range. */
export function PeriodPicker({
  mode,
  month,
  from,
  to,
}: {
  mode: "month" | "range";
  month: string;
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
      <div className={`flex items-center gap-1 ${inRange ? "opacity-60" : ""}`}>
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9"
          aria-label="Previous month"
          onClick={() => shiftMonth(-1)}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <MonthPicker value={month} max={thisMonth} onChange={(v) => go({ month: v })} />
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9"
          aria-label="Next month"
          disabled={!inRange && month >= thisMonth}
          onClick={() => shiftMonth(1)}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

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
      {inRange && (
        <Button variant="ghost" size="sm" className="h-9 gap-1" onClick={() => go({})}>
          <X className="h-3.5 w-3.5" /> Back to this month
        </Button>
      )}
      {!inRange && month !== thisMonth && (
        <Button variant="ghost" size="sm" className="h-9" onClick={() => go({})}>
          This month
        </Button>
      )}
    </div>
  );
}
