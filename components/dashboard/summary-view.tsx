import Link from "next/link";
import type { PeriodSummary } from "@/lib/period-summary";
import { formatINR } from "@/lib/finance";
import { CategoryIcon } from "@/components/category-icon";
import { CategoryDrilldown } from "@/components/dashboard/category-drilldown";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";

function Change({ now, before, goodWhenUp }: { now: number; before: number; goodWhenUp: boolean }) {
  if (before <= 0) return null;
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return <span className="text-xs text-muted-foreground">same as previous period</span>;
  const up = pct > 0;
  const good = up === goodWhenUp;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs ${
        good ? "text-emerald-600 dark:text-emerald-500" : "text-destructive"
      }`}
    >
      <Icon className="h-3 w-3" />
      {Math.abs(pct)}% vs previous period
    </span>
  );
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-border/60 p-5 ${className}`}>{children}</div>;
}

export function SummaryView({ s }: { s: PeriodSummary }) {
  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const maxBar = Math.max(1, ...s.series.map((b) => Math.max(b.income, b.expense)));

  if (s.txCount === 0 && s.owed.entries === 0) {
    return (
      <Card className="text-center py-12">
        <p className="font-medium">Nothing recorded between {fmtDate(s.fromISO)} and {fmtDate(s.toISO)}</p>
        <p className="text-sm text-muted-foreground mt-1">Pick another period or log some transactions.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">
        {fmtDate(s.fromISO)} – {fmtDate(s.toISO)} · {s.days} {s.days === 1 ? "day" : "days"} ·{" "}
        {s.txCount} transactions
      </p>

      {/* Headline numbers */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Income</p>
          <p className="mt-1 text-xl font-bold font-mono text-emerald-600 dark:text-emerald-500">
            {formatINR(s.income)}
          </p>
          <Change now={s.income} before={s.prev.income} goodWhenUp />
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Spent</p>
          <p className="mt-1 text-xl font-bold font-mono">{formatINR(s.expense)}</p>
          <Change now={s.expense} before={s.prev.expense} goodWhenUp={false} />
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Net</p>
          <p
            className={`mt-1 text-xl font-bold font-mono ${
              s.net >= 0 ? "text-emerald-600 dark:text-emerald-500" : "text-destructive"
            }`}
          >
            {s.net < 0 ? "−" : ""}
            {formatINR(Math.abs(s.net))}
          </p>
          {s.savingsRate !== null && (
            <span className="text-xs text-muted-foreground">Saved {s.savingsRate}% of income</span>
          )}
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Avg / day</p>
          <p className="mt-1 text-xl font-bold font-mono">{formatINR(s.avgPerDay)}</p>
          <span className="text-xs text-muted-foreground">spending</span>
        </Card>
      </div>

      {/* Over time */}
      <Card>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold">{s.seriesUnit === "day" ? "Day by day" : "Month by month"}</h2>
          <div className="flex gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Income
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-primary" /> Spent
            </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <div
            className="flex items-end gap-1 h-40"
            style={{ minWidth: `${Math.max(100, s.series.length * 18)}px` }}
          >
            {s.series.map((b, i) => (
              <div
                key={i}
                className="flex-1 h-full flex items-end gap-px group relative"
                title={`${b.label}: spent ${formatINR(b.expense)}${b.income ? `, income ${formatINR(b.income)}` : ""}`}
              >
                <div
                  className="flex-1 rounded-t bg-emerald-500/80"
                  style={{ height: `${(b.income / maxBar) * 100}%` }}
                />
                <div
                  className="flex-1 rounded-t bg-primary"
                  style={{ height: `${(b.expense / maxBar) * 100}%` }}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[10px] text-muted-foreground mt-1.5">
            <span>{s.series[0]?.label}</span>
            <span>{s.series[s.series.length - 1]?.label}</span>
          </div>
        </div>
      </Card>

      <div className="grid md:grid-cols-2 gap-6">
        {/* Where it went */}
        <Card className="space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-semibold">Where it went</h2>
            <span className="text-[11px] text-muted-foreground">Tap a category to see its transactions</span>
          </div>
          {s.categories.length === 0 ? (
            <p className="text-sm text-muted-foreground">No spending in this period.</p>
          ) : (
            s.categories.map((c) => {
              const pct = s.expense > 0 ? Math.round((c.amount / s.expense) * 100) : 0;
              return (
                <CategoryDrilldown key={c.category} category={c.category}>
                  <div className="flex items-center justify-between text-sm gap-2">
                    <span className="capitalize flex items-center gap-2 min-w-0">
                      <CategoryIcon name={c.category} colored className="h-4 w-4 shrink-0" />
                      <span className="truncate">{c.category}</span>
                      <span className="text-xs text-muted-foreground">×{c.count}</span>
                    </span>
                    <span className="font-mono shrink-0">
                      {formatINR(c.amount)} <span className="text-muted-foreground text-xs">{pct}%</span>
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                  </div>
                </CategoryDrilldown>
              );
            })
          )}
        </Card>

        <div className="space-y-6">
          {/* Biggest expenses */}
          <Card className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Biggest expenses</h2>
              <Link href="#all-transactions" className="text-xs text-muted-foreground hover:underline">
                All transactions
              </Link>
            </div>
            {s.topExpenses.length === 0 ? (
              <p className="text-sm text-muted-foreground">None.</p>
            ) : (
              s.topExpenses.map((t) => (
                <div key={t.id} className="flex items-center justify-between text-sm gap-3">
                  <span className="min-w-0">
                    <span className="block truncate">{t.note}</span>
                    <span className="text-xs text-muted-foreground capitalize">
                      {t.category} · {new Date(t.dateISO).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                    </span>
                  </span>
                  <span className="font-mono shrink-0">{formatINR(t.amount)}</span>
                </div>
              ))
            )}
          </Card>

          {/* Income & payment mode */}
          <Card className="space-y-3 text-sm">
            <h2 className="font-semibold">Income sources</h2>
            {s.incomeSources.length === 0 ? (
              <p className="text-muted-foreground">No income logged.</p>
            ) : (
              s.incomeSources.map((c) => (
                <div key={c.category} className="flex justify-between">
                  <span className="capitalize">{c.category}</span>
                  <span className="font-mono">{formatINR(c.amount)}</span>
                </div>
              ))
            )}
            {s.byPaymentMode.length > 0 && (
              <>
                <h2 className="font-semibold pt-2">Paid with</h2>
                {s.byPaymentMode.map((p) => (
                  <div key={p.mode} className="flex justify-between">
                    <span>{p.mode}</span>
                    <span className="font-mono">{formatINR(p.amount)}</span>
                  </div>
                ))}
              </>
            )}
            {s.owed.entries > 0 && (
              <>
                <h2 className="font-semibold pt-2">Lent &amp; borrowed</h2>
                <div className="flex justify-between">
                  <span>You lent</span>
                  <span className="font-mono">{formatINR(s.owed.lent)}</span>
                </div>
                <div className="flex justify-between">
                  <span>You borrowed</span>
                  <span className="font-mono">{formatINR(s.owed.borrowed)}</span>
                </div>
              </>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
