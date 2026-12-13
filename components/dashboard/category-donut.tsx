"use client";

import { useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { findCategory } from "@/lib/categories";
import { useCategories } from "@/components/categories/categories-provider";
import { CategoryIcon } from "@/components/category-icon";
import { formatINR } from "@/lib/finance";
import { cn } from "@/lib/utils";

interface CategoryData {
  name: string;
  value: number;
  count: number;
}

const FALLBACK = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

export function CategoryDonut({ data }: { data: CategoryData[] }) {
  const categories = useCategories();
  const [active, setActive] = useState<string | null>(null);

  if (!data.length) {
    return (
      <div className="flex h-[200px] items-center justify-center text-sm text-muted-foreground">
        No expense data this month
      </div>
    );
  }

  const total = data.reduce((sum, d) => sum + d.value, 0);
  const color = (name: string, i: number) => findCategory(categories, name)?.color || FALLBACK[i % FALLBACK.length];
  const share = (value: number) => Math.round((value / total) * 100);
  const selected = data.find((d) => d.name === active);

  return (
    <div className="space-y-3">
      <div className="relative h-[210px] w-full">
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="max-w-32 truncate text-[11px] text-muted-foreground capitalize">
            {selected ? selected.name : "Total spent"}
          </span>
          <span className="font-mono text-2xl font-medium">{formatINR(selected?.value ?? total)}</span>
          {selected && <span className="text-[11px] text-muted-foreground">{share(selected.value)}%</span>}
        </div>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              innerRadius={76}
              outerRadius={96}
              startAngle={225}
              endAngle={-45}
              paddingAngle={2}
              minAngle={6}
              cornerRadius={6}
              animationDuration={800}
              onMouseEnter={(_, i) => setActive(data[i].name)}
              onMouseLeave={() => setActive(null)}
            >
              {data.map((entry, i) => (
                <Cell
                  key={entry.name}
                  fill={color(entry.name, i)}
                  stroke="none"
                  opacity={!selected || selected.name === entry.name ? 1 : 0.3}
                />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </div>

      <ul>
        {data.slice(0, 6).map((item, i) => (
          <li
            key={item.name}
            tabIndex={0}
            onMouseEnter={() => setActive(item.name)}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive(item.name)}
            onBlur={() => setActive(null)}
            className={cn("rounded-xl px-2 py-1.5 transition-colors", active === item.name && "bg-muted")}
          >
            <div className="flex items-center gap-2 text-sm">
              <span style={{ color: color(item.name, i) }}>
                <CategoryIcon name={item.name} className="h-3.5 w-3.5 shrink-0" />
              </span>
              <span className="min-w-0 flex-1 truncate capitalize">{item.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{share(item.value)}%</span>
              <span className="w-20 text-right font-mono font-medium">{formatINR(item.value)}</span>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full"
                style={{ width: `${share(item.value)}%`, background: color(item.name, i) }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
