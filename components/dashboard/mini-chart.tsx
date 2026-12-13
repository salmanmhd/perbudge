"use client";

import { Area, AreaChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { TooltipBox } from "@/components/charts/chart-tooltip";
import type { ChartTooltipProps } from "@/lib/chart-types";

interface Point {
  label: string;
  value: number;
}

function PointTooltip({ active, payload, name }: ChartTooltipProps<Point> & { name: string }) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return <TooltipBox title={p.label} rows={[{ label: name, value: p.value }]} />;
}

/** The line inside a stat card: no axes, the latest point marked, values on hover. */
export function MiniChart({ data, name, color, id }: { data: Point[]; name: string; color: string; id: string }) {
  const last = data.at(-1);
  return (
    <div className="h-14 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 6, left: 6, bottom: 2 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="label" hide />
          <YAxis hide domain={[(min: number) => Math.min(0, min), "dataMax"]} />
          {data.some((p) => p.value < 0) && <ReferenceLine y={0} stroke={color} strokeOpacity={0.35} strokeDasharray="2 3" />}
          <Tooltip
            content={<PointTooltip name={name} />}
            cursor={{ stroke: color, strokeDasharray: "3 3" }}
            allowEscapeViewBox={{ y: true }}
            wrapperStyle={{ zIndex: 20 }}
          />
          <Area type="monotone" dataKey="value" stroke={color} strokeWidth={2.5} fill={`url(#${id})`} activeDot={{ r: 4 }} />
          {last && data.length > 1 && <ReferenceDot x={last.label} y={last.value} r={4} fill={color} stroke="none" />}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
