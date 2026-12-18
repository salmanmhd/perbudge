import Link from "next/link";
import type { PeriodSummary } from "@/lib/period-summary";
import { formatINR } from "@/lib/finance";
import { IST_TIMEZONE } from "@/lib/time";
import { CategoryIcon } from "@/components/category-icon";
import { CategoryDrilldown } from "@/components/dashboard/category-drilldown";
import { PeriodChart } from "@/components/dashboard/period-chart";
import { StatTile } from "@/components/dashboard/stat-tile";
import { ArrowDownRight, ArrowUpRight, CalendarDays, Receipt, Scale, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";

function Change({ now, before, goodWhenUp, onHero }: { now: number; before: number; goodWhenUp: boolean; onHero?: boolean }) {
  if (before <= 0) return null;
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return <>Same as the previous period</>;
  const up = pct > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5",
        !onHero && (up === goodWhenUp ? "text-emerald-600 dark:text-emerald-300" : "text-destructive")
      )}
    >
      <Icon className="h-3 w-3" />
      {Math.abs(pct)}% vs previous period
    </span>
  );
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("min-w-0 translucent-surface p-4 md:p-5", className)}>{children}</div>;
}

export function SummaryView({ s }: { s: PeriodSummary }) {
  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: IST_TIMEZONE,
    });

  if (s.txCount === 0 && s.owed.entries === 0) {
    return (
      <Card className="py-12 text-center">
        <p className="font-medium">Nothing recorded between {fmtDate(s.fromISO)} and {fmtDate(s.toISO)}</p>
        <p className="mt-1 text-sm text-muted-foreground">Pick another period or log some transactions.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        {fmtDate(s.fromISO)} – {fmtDate(s.toISO)} · {s.days} {s.days === 1 ? "day" : "days"} ·{" "}
        {s.txCount} transactions
      </p>

      {/* Headline numbers */}
      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <StatTile
          stack
          hero
          icon={Receipt}
          label="Spent"
          href={`/dashboard/transactions?from=${s.fromISO.slice(0, 10)}&to=${s.toISO.slice(0, 10)}&type=expense`}
          info={{
            title: "Spent",
            body: (
              <>
                <p>Every expense in this period, including EMI and bill payments you recorded.</p>
                <p>Not counted: payments to a credit card&apos;s bill (the purchases were counted when you made them) and transfers.</p>
                <p>Tap the figure to see the records.</p>
              </>
            ),
          }}
          value={formatINR(s.expense)}
          sub={<Change now={s.expense} before={s.prev.expense} goodWhenUp={false} onHero />}
        />
        <StatTile
          stack
          icon={Wallet}
          label="Income"
          href={`/dashboard/transactions?from=${s.fromISO.slice(0, 10)}&to=${s.toISO.slice(0, 10)}&type=income`}
          info={{ title: "Income", body: <p>Money received in this period, including settlements of money people owed you that you recorded. Tap the figure to see the records.</p> }}
          value={formatINR(s.income)}
          sub={<Change now={s.income} before={s.prev.income} goodWhenUp />}
        />
        <StatTile
          stack
          icon={Scale}
          label="Net"
          info={{ title: "Net", body: <p>Income minus spending for this period. If it is negative you spent more than came in. Transfers are left out.</p> }}
          tone={s.net >= 0 ? "good" : "bad"}
          value={`${s.net < 0 ? "−" : ""}${formatINR(Math.abs(s.net))}`}
          sub={s.savingsRate !== null ? `Saved ${s.savingsRate}% of income` : undefined}
        />
        <StatTile
          stack
          icon={CalendarDays}
          label="Average a day"
          info={{ title: "Average a day", body: <p>Spending divided by the number of days in the period, not only the days you logged something.</p> }}
          value={formatINR(s.avgPerDay)}
          sub="Spending"
        />
      </div>

      {/* Over time */}
      <Card>
        <PeriodChart data={s.series} title={`${{ day: "Day by day", month: "Month by month", year: "Year by year" }[s.seriesUnit]}`} />
      </Card>

      {/* grid-cols-1: without it, one long name widens the whole page on a phone. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Where it went */}
        <Card className="space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-medium">Where it went</h2>
            <span className="text-[11px] text-muted-foreground">Tap a category to see its transactions</span>
          </div>
          {s.categories.length === 0 ? (
            <p className="text-sm text-muted-foreground">No spending in this period.</p>
          ) : (
            s.categories.map((c) => {
              const pct = s.expense > 0 ? Math.round((c.amount / s.expense) * 100) : 0;
              return (
                <CategoryDrilldown key={c.category} category={c.category}>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2 capitalize">
                      <CategoryIcon name={c.category} colored className="h-4 w-4 shrink-0" />
                      <span className="truncate">{c.category}</span>
                      <span className="text-xs text-muted-foreground">×{c.count}</span>
                    </span>
                    <span className="shrink-0 font-mono">
                      {formatINR(c.amount)} <span className="text-xs text-muted-foreground">{pct}%</span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-chart-1" style={{ width: `${pct}%` }} />
                  </div>
                </CategoryDrilldown>
              );
            })
          )}
        </Card>

        <div className="min-w-0 space-y-4">
          {s.payees.length > 0 && (
            <Card className="space-y-2.5">
              <h2 className="text-base font-medium">Paid the most</h2>
              {s.payees.map((p) => (
                <div key={p.name} className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="truncate">{p.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">×{p.count}</span>
                  </span>
                  <span className="shrink-0 font-mono">{formatINR(p.amount)}</span>
                </div>
              ))}
            </Card>
          )}

          {/* Biggest expenses */}
          <Card className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-medium">Biggest expenses</h2>
              <Link href="#all-transactions" className="text-xs text-muted-foreground hover:underline">
                All transactions
              </Link>
            </div>
            {s.topExpenses.length === 0 ? (
              <p className="text-sm text-muted-foreground">None.</p>
            ) : (
              s.topExpenses.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate">{t.note}</span>
                    <span className="text-xs text-muted-foreground capitalize">
                      {t.category} · {fmtDate(t.dateISO)}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono">{formatINR(t.amount)}</span>
                </div>
              ))
            )}
          </Card>

          {/* Income & payment mode */}
          <Card className="space-y-3 text-sm">
            <h2 className="text-base font-medium">Income sources</h2>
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
                <h2 className="pt-2 text-base font-medium">Paid with</h2>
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
                <h2 className="pt-2 text-base font-medium">Lent &amp; borrowed</h2>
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
