"use client";

import { Area, AreaChart, CartesianGrid, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatINR, type LoanTrajectory, type TrajectoryPoint } from "@/lib/finance";
import type { ChartTooltipProps } from "@/lib/chart-types";
import { AXIS_TICK, TooltipBox, compactAmount } from "@/components/charts/chart-tooltip";
import { PartyPopper } from "lucide-react";

function PointTooltip({
  active,
  payload,
  field,
  label,
}: ChartTooltipProps<TrajectoryPoint> & { field: "outstanding" | "outflow"; label: string }) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return <TooltipBox title={p.label} rows={[{ label, value: p[field] }]} />;
}

function LineCard({
  data,
  field,
  color,
  shape,
  label,
  marks = [],
}: {
  data: TrajectoryPoint[];
  field: "outstanding" | "outflow";
  color: string;
  shape: "monotone" | "stepAfter";
  label: string;
  /** Month labels to mark with a dot on the line. */
  marks?: string[];
}) {
  const id = `loan-${field}`;
  return (
    <div className="h-[220px] w-full md:h-[260px]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 10, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" />
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" minTickGap={32} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} tickFormatter={compactAmount} />
          <Tooltip content={<PointTooltip field={field} label={label} />} cursor={{ stroke: color, strokeDasharray: "3 3" }} />
          <Area
            type={shape}
            dataKey={field}
            stroke={color}
            strokeWidth={3}
            fill={`url(#${id})`}
            activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 3 }}
          />
          {marks.map((month) => {
            const point = data.find((p) => p.label === month);
            return point ? (
              <ReferenceDot key={month} x={month} y={point[field]} r={5} fill="var(--chart-2)" stroke="var(--card)" strokeWidth={3} />
            ) : null;
          })}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LoanTrajectoryChart({ trajectory }: { trajectory: LoanTrajectory }) {
  const { points, freedEvents, debtFreeLabel, monthsToDebtFree, currentMonthlyOutflow, totalOutstanding } = trajectory;
  if (points.length < 2) return null;

  const years = Math.floor(monthsToDebtFree / 12);
  const months = monthsToDebtFree % 12;
  const durationText = [years ? `${years}y` : "", months ? `${months}m` : ""].filter(Boolean).join(" ") || "—";

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <section className="min-w-0 translucent-surface p-4 md:p-5 xl:col-span-2">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-medium">Balance left to repay</h2>
            <p className="font-mono text-2xl font-medium">{formatINR(totalOutstanding)}</p>
          </div>
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-chart-2" /> A loan closes · {durationText} to clear
          </p>
        </div>
        <div className="mt-2">
          <LineCard
            data={points}
            field="outstanding"
            color="var(--chart-1)"
            shape="monotone"
            label="Balance left"
            marks={freedEvents.map((e) => e.label)}
          />
        </div>
      </section>

      <section className="min-w-0 translucent-surface p-4 md:p-5">
        <h2 className="text-base font-medium">Monthly payment</h2>
        <p className="font-mono text-2xl font-medium">{formatINR(currentMonthlyOutflow)}</p>
        <div className="mt-2">
          <LineCard data={points} field="outflow" color="var(--chart-3)" shape="stepAfter" label="Monthly payment" />
        </div>
      </section>

      {freedEvents.length > 0 && (
        <section className="translucent-surface p-4 md:p-5 xl:col-span-3">
          <h2 className="text-base font-medium">As each loan clears, cash frees up</h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {freedEvents.map((e, i) => (
              <li key={e.name + i} className="flex items-center justify-between gap-3 rounded-2xl bg-muted/70 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{e.name}</p>
                  <p className="text-xs text-muted-foreground">clears {e.label}</p>
                </div>
                <span className="shrink-0 font-mono text-sm font-medium text-emerald-600 dark:text-emerald-300">
                  +{formatINR(e.emiFreed)}/mo
                </span>
              </li>
            ))}
            <li className="flex items-center gap-2 rounded-2xl bg-primary/10 px-4 py-2.5 text-sm">
              <PartyPopper className="h-4 w-4 shrink-0 text-primary" />
              <span className="font-medium">Debt-free by {debtFreeLabel}</span>
            </li>
          </ul>
        </section>
      )}
    </div>
  );
}
