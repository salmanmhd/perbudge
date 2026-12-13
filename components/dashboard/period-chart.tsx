"use client";

import { useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS_TICK, TooltipBox, compactAmount } from "@/components/charts/chart-tooltip";
import { cn } from "@/lib/utils";
import type { ChartTooltipProps } from "@/lib/chart-types";

interface Bucket {
  label: string;
  income: number;
  expense: number;
}

const SERIES = {
  spent: { key: "expense", label: "Spent", color: "var(--chart-1)" },
  income: { key: "income", label: "Income", color: "var(--chart-2)" },
} as const;
type View = keyof typeof SERIES | "both";

function BucketTooltip({ active, payload }: ChartTooltipProps<Bucket>) {
  const b = payload?.[0]?.payload;
  if (!active || !b) return null;
  return (
    <TooltipBox
      title={b.label}
      rows={[
        { label: "Spent", value: b.expense, color: "var(--chart-1)" },
        { label: "Income", value: b.income, color: "var(--chart-2)" },
      ]}
    />
  );
}

/**
 * One point for each day or month of a period. Spending shows on its own first:
 * a salary day next to it would flatten every other day.
 */
export function PeriodChart({
  data,
  title,
  initialView = "spent",
}: {
  data: Bucket[];
  /** Left out where the card around it already has a heading. */
  title?: string;
  initialView?: View;
}) {
  const [view, setView] = useState<View>(initialView);
  const show = (key: keyof typeof SERIES) => view === key || view === "both";
  // A single point can't draw a line, so give it a dot.
  const dot = data.length === 1;
  return (
    <>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      {title && <h2 className="text-base font-medium">{title}</h2>}
      <div className="ml-auto flex rounded-full bg-muted p-1 text-[11px] font-medium">
        {(["spent", "income", "both"] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => setView(v)}
            className={cn(
              "flex items-center gap-1.5 rounded-full px-3 py-1 capitalize transition-colors",
              view === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
            )}
          >
            {v !== "both" && <span className="h-2 w-2 rounded-full" style={{ background: SERIES[v].color }} />}
            {v}
          </button>
        ))}
      </div>
    </div>
    <div className="h-[240px] w-full md:h-[300px]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 8, left: -14, bottom: 0 }}>
          <defs>
            <linearGradient id="period-spent" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="period-income" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.18} />
              <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" />
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" minTickGap={32} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} tickFormatter={compactAmount} />
          <Tooltip content={<BucketTooltip />} cursor={{ stroke: "var(--chart-1)", strokeDasharray: "3 3" }} />
          {show("income") && (
            <Area type="monotone" dataKey="income" stroke="var(--chart-2)" strokeWidth={2} fill="url(#period-income)" dot={dot} />
          )}
          {show("spent") && <Area
            type="monotone"
            dataKey="expense"
            stroke="var(--chart-1)"
            strokeWidth={2.5}
            fill="url(#period-spent)"
            dot={dot}
            activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 3 }}
          />}
        </AreaChart>
      </ResponsiveContainer>
    </div>
    </>
  );
}
