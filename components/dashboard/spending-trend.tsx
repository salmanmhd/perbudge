"use client";

import { useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { SpendingChart } from "@/components/dashboard/spending-chart";
import { PeriodChart } from "@/components/dashboard/period-chart";
import { AXIS_TICK, TooltipBox, compactAmount } from "@/components/charts/chart-tooltip";
import { formatINR } from "@/lib/finance";
import { cn } from "@/lib/utils";
import type { ChartTooltipProps } from "@/lib/chart-types";
import type { OverviewTrends } from "@/lib/actions/dashboard-data";

interface Point {
  day: number;
  actual?: number;
  projected?: number;
  last?: number;
}

/** The median day, so one rent payment doesn't skew the projection. */
function typicalDay({ thisMonth, today }: OverviewTrends) {
  if (today < 4) return 0;
  const sorted = [...thisMonth].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function buildPoints(trends: OverviewTrends): Point[] {
  const { thisMonth, lastMonth, today, daysInMonth } = trends;
  const median = typicalDay(trends);
  let actual = 0;
  let last = 0;
  return Array.from({ length: daysInMonth }, (_, i) => {
    const point: Point = { day: i + 1 };
    if (i < today) point.actual = actual += thisMonth[i];
    if (median > 0 && i >= today - 1) point.projected = actual + median * (i + 1 - today);
    if (i < lastMonth.length) point.last = last += lastMonth[i];
    return point;
  });
}

function TrendTooltip({ active, payload, trends }: ChartTooltipProps<Point> & { trends: OverviewTrends }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const rows = [
    { label: trends.monthLabel, value: point.actual, color: "var(--chart-1)" },
    { label: "Projected", value: point.actual === undefined ? point.projected : undefined, color: "var(--chart-2)" },
    { label: trends.lastMonthLabel, value: point.last, color: "#9aa9a6" },
  ].filter((r): r is { label: string; value: number; color: string } => r.value !== undefined);
  return <TooltipBox title={`By day ${point.day}`} rows={rows} />;
}

export function SpendingTrend({
  trends,
  daily,
  budget,
}: {
  trends: OverviewTrends;
  daily: { date: string; amount: number; label: string }[];
  budget: number | null;
}) {
  const [view, setView] = useState<"trend" | "daily" | "6 months">("trend");
  const points = buildPoints(trends);
  const soFar = points[trends.today - 1]?.actual ?? 0;
  const projected = points.at(-1)?.projected;
  const legend = [
    { label: trends.monthLabel, color: "var(--chart-1)" },
    ...(projected !== undefined ? [{ label: "Projected", color: "var(--chart-2)" }] : []),
    { label: trends.lastMonthLabel, color: "var(--muted-foreground)" },
  ];
  const facts = [
    { label: "So far", value: soFar },
    ...(projected !== undefined ? [{ label: "Likely month end", value: projected }] : []),
    { label: `${trends.lastMonthLabel} total`, value: trends.lastMonth.reduce((a, b) => a + b, 0) },
  ];

  return (
    <section className="h-full translucent-surface p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-medium">Spending trend</h2>
          <p className="text-xs text-muted-foreground">
            {view === "trend" ? "Running total this month" : view === "daily" ? "Each day, last 30 days" : "Month by month"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {view === "trend" && (
            <ul className="hidden items-center gap-3 text-[11px] text-muted-foreground sm:flex">
              {legend.map((l) => (
                <li key={l.label} className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: l.color }} />
                  {l.label}
                </li>
              ))}
            </ul>
          )}
          <div className="flex rounded-full bg-muted p-1 text-[11px] font-medium">
            {(["trend", "daily", "6 months"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={cn(
                  "rounded-full px-3 py-1 capitalize transition-colors",
                  view === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                )}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      {view === "trend" && (
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2">
          {facts.map((f) => (
            <div key={f.label}>
              <dt className="text-[11px] text-muted-foreground">{f.label}</dt>
              <dd className="font-mono text-lg font-medium">{formatINR(f.value)}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-3">
        {view === "daily" ? (
          <SpendingChart data={daily} />
        ) : view === "6 months" ? (
          <PeriodChart data={trends.months} initialView="both" />
        ) : (
          <div className="h-[240px] w-full md:h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={points} margin={{ top: 24, right: 8, left: -14, bottom: 0 }}>
                <defs>
                  <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.34} />
                    <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" />
                <XAxis
                  dataKey="day"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  interval="preserveStartEnd"
                  minTickGap={24}
                  tick={AXIS_TICK}
                />
                <YAxis tickLine={false} axisLine={false} tickFormatter={compactAmount} tick={AXIS_TICK} />
                <Tooltip content={<TrendTooltip trends={trends} />} cursor={{ stroke: "var(--chart-1)", strokeDasharray: "3 3" }} />
                {/* Today: a soft column behind the point */}
                <ReferenceLine x={trends.today} stroke="var(--chart-1)" strokeWidth={22} strokeOpacity={0.1} />
                {budget ? (
                  <ReferenceLine
                    y={budget}
                    stroke="var(--destructive)"
                    strokeOpacity={0.6}
                    strokeDasharray="2 4"
                    ifOverflow="extendDomain"
                    label={{ value: `Budget ${compactAmount(budget)}`, position: "insideTopLeft", fontSize: 11, fill: "var(--destructive)" }}
                  />
                ) : null}
                <Line type="monotone" dataKey="last" stroke="var(--muted-foreground)" strokeOpacity={0.5} strokeWidth={1.5} dot={false} />
                <Area
                  type="monotone"
                  dataKey="actual"
                  stroke="var(--chart-1)"
                  strokeWidth={3}
                  fill="url(#trend-fill)"
                  dot={false}
                  activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 3 }}
                />
                <Line type="monotone" dataKey="projected" stroke="var(--chart-2)" strokeWidth={2.5} strokeDasharray="2 5" strokeLinecap="round" dot={false} />
                <ReferenceDot x={trends.today} y={soFar} r={6} fill="var(--chart-1)" stroke="var(--card)" strokeWidth={3} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  );
}
