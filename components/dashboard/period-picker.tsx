"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ChevronLeft, ChevronRight } from "lucide-react";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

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
  const [tab, setTab] = useState(mode);
  const [rFrom, setFrom] = useState(from);
  const [rTo, setTo] = useState(to);

  const [y, m] = month.split("-").map(Number);
  const now = new Date();
  const isCurrent = y === now.getFullYear() && m === now.getMonth() + 1;
  const go = (qs: string) => router.push(`/dashboard/summary?${qs}`);
  const shiftMonth = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    go(`month=${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  };
  const preset = (daysBack: number) => {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - (daysBack - 1));
    go(`from=${ymd(start)}&to=${ymd(end)}`);
  };

  const monthLabel = new Date(y, m - 1, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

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
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="font-semibold min-w-[130px] text-center hidden sm:inline">
            {mode === "month" ? monthLabel : "Pick a month"}
          </span>
          <Input
            type="month"
            aria-label="Choose month"
            value={month}
            onChange={(e) => e.target.value && go(`month=${e.target.value}`)}
            className="h-10 w-[150px]"
          />
          <Button
            variant="outline"
            size="icon"
            aria-label="Next month"
            disabled={isCurrent && mode === "month"}
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          {!(isCurrent && mode === "month") && (
            <Button variant="ghost" size="sm" onClick={() => go("")}>
              This month
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-muted-foreground space-y-1">
              <span>From</span>
              <Input type="date" value={rFrom} max={rTo} onChange={(e) => setFrom(e.target.value)} className="h-10" />
            </label>
            <label className="text-xs text-muted-foreground space-y-1">
              <span>To</span>
              <Input type="date" value={rTo} min={rFrom} onChange={(e) => setTo(e.target.value)} className="h-10" />
            </label>
            <Button className="h-10" disabled={!rFrom || !rTo} onClick={() => go(`from=${rFrom}&to=${rTo}`)}>
              Show
            </Button>
          </div>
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
            <Button
              variant="outline"
              size="sm"
              onClick={() => go(`from=${now.getFullYear()}-01-01&to=${ymd(now)}`)}
            >
              This year
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
