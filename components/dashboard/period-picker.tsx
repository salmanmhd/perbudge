"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MonthPicker } from "@/components/ui/month-picker";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { ChevronLeft, ChevronRight } from "lucide-react";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const PERIOD_KEYS = ["month", "from", "to", "page"];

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
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState(mode);

  const [y, m] = month.split("-").map(Number);
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const isCurrent = month === thisMonth && mode === "month";

  /** Navigate with a new period, keeping other filters (type, search, hidden categories). */
  const go = (period: Record<string, string>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const k of PERIOD_KEYS) params.delete(k);
    for (const [k, v] of Object.entries(period)) params.set(k, v);
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  };
  const shiftMonth = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    go({ month: `${d.getFullYear()}-${pad(d.getMonth() + 1)}` });
  };
  const preset = (daysBack: number) => {
    const start = new Date();
    start.setDate(start.getDate() - (daysBack - 1));
    go({ from: ymd(start), to: ymd(new Date()) });
  };

  return (
    <div className="rounded-2xl border border-border/60 p-3 space-y-3">
      <div className="flex gap-1 rounded-xl bg-muted p-1 w-fit text-sm">
        {(["month", "range"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 rounded-lg transition-colors ${
              tab === t ? "bg-background shadow-sm font-medium" : "text-muted-foreground"
            }`}
          >
            {t === "month" ? "By month" : "Date range"}
          </button>
        ))}
      </div>

      {tab === "month" ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <MonthPicker value={month} max={thisMonth} onChange={(v) => go({ month: v })} />
          <Button
            variant="outline"
            size="icon"
            aria-label="Next month"
            disabled={month >= thisMonth}
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          {!isCurrent && (
            <Button variant="ghost" size="sm" onClick={() => go({})}>
              This month
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <DateRangePicker
            from={mode === "range" ? from : undefined}
            to={mode === "range" ? to : undefined}
            onChange={(f, t) => go({ from: f, to: t })}
            disableFuture
          />
          <div className="flex flex-wrap gap-1.5">
            {[
              ["Last 7 days", 7],
              ["Last 30 days", 30],
              ["Last 90 days", 90],
              ["Last 12 months", 365],
            ].map(([label, n]) => (
              <Button key={label} variant="outline" size="sm" onClick={() => preset(n as number)}>
                {label}
              </Button>
            ))}
            <Button variant="outline" size="sm" onClick={() => go({ from: `${now.getFullYear()}-01-01`, to: ymd(now) })}>
              This year
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
