"use client";

import { Area, AreaChart, CartesianGrid, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS_TICK, TooltipBox, compactAmount } from "@/components/charts/chart-tooltip";
import { istDateKey } from "@/lib/time";
import type { ChartTooltipProps } from "@/lib/chart-types";

interface DailyData {
  date: string;
  amount: number;
  label: string;
}

function DayTooltip({ active, payload }: ChartTooltipProps<DailyData>) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return <TooltipBox title={point.label} rows={[{ label: "Spent", value: point.amount }]} />;
}

export function SpendingChart({ data }: { data: DailyData[] }) {
  if (!data.length) {
    return (
      <div className="flex h-[200px] items-center justify-center text-sm text-muted-foreground">
        No spending data available
      </div>
    );
  }

  const today = data.find((d) => d.date === istDateKey());
  const spendDays = data.filter((d) => d.amount > 0).map((d) => d.amount).sort((a, b) => a - b);
  const typical = spendDays[Math.floor(spendDays.length / 2)];

  return (
    <div className="h-[240px] w-full md:h-[300px]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 16, right: 8, left: -14, bottom: 0 }}>
          <defs>
            <linearGradient id="day-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" />
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" minTickGap={40} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} tickFormatter={compactAmount} />
          <Tooltip content={<DayTooltip />} cursor={{ stroke: "var(--chart-1)", strokeDasharray: "3 3" }} />
          {typical ? (
            <ReferenceLine
              y={typical}
              stroke="var(--chart-2)"
              strokeDasharray="2 4"
              label={{ value: `Typical ${compactAmount(typical)}`, position: "insideTopRight", fontSize: 11, fill: "var(--chart-2)" }}
            />
          ) : null}
          <Area
            type="monotone"
            dataKey="amount"
            stroke="var(--chart-1)"
            strokeWidth={2.5}
            fill="url(#day-fill)"
            activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 3 }}
          />
          {today && <ReferenceDot x={today.label} y={today.amount} r={5} fill="var(--chart-2)" stroke="var(--card)" strokeWidth={3} />}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
