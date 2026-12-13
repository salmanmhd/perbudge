import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, PiggyBank, Receipt, Scale, Wallet } from "lucide-react";
import { formatINR } from "@/lib/finance";
import { cn } from "@/lib/utils";
import { MiniChart } from "@/components/dashboard/mini-chart";
import { Ring } from "@/components/charts/ring";
import type { OverviewTrends } from "@/lib/actions/dashboard-data";

/** A change badge coloured by whether the change is good, not by its direction. */
export function ChangeBadge({ percent, goodWhen }: { percent: number; goodWhen: "up" | "down" }) {
  const up = percent >= 0;
  const good = goodWhen === "up" ? up : !up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
        good
          ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
          : "bg-amber-500/15 text-amber-700 dark:text-amber-400"
      )}
    >
      <Icon className="h-3 w-3" />
      {up ? "+" : "−"}
      {Math.min(Math.abs(Math.round(percent)), 999)}%
    </span>
  );
}

function IconChip({ icon: Icon, className }: { icon: typeof Wallet; className?: string }) {
  return (
    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-border", className)}>
      <Icon className="h-4 w-4" />
    </span>
  );
}

const CARD = "flex min-w-0 flex-col justify-between gap-3 translucent-surface p-4 md:p-5";

interface StatCardsProps {
  expense: number;
  income: number;
  balance: number;
  todaySpent: number;
  todayCount: number;
  budget: number | null;
  expenseChange: number | null;
  trends: OverviewTrends;
}

export function StatCards({
  expense,
  income,
  balance,
  todaySpent,
  todayCount,
  budget,
  expenseChange,
  trends,
}: StatCardsProps) {
  const cumulative = trends.thisMonth.reduce<number[]>((acc, v) => [...acc, (acc.at(-1) ?? 0) + v], []);
  const used = budget ? Math.round((expense / budget) * 100) : null;
  const daysLeft = trends.daysInMonth - trends.today + 1;

  return (
    <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
      {/* Spent: the headline card, filled */}
      <div
        className="hero-teal col-span-2 flex min-w-0 flex-col justify-between gap-3 rounded-3xl p-4 md:p-5 xl:col-span-1"
      >
        <div className="flex items-center justify-between gap-2">
          <IconChip icon={Receipt} className="ring-white/30" />
          {expenseChange !== null && (
            <span className="rounded-full bg-white/18 px-2 py-0.5 text-[11px] font-medium">
              {expenseChange >= 0 ? "+" : "−"}
              {Math.min(Math.abs(Math.round(expenseChange)), 999)}% vs {trends.lastMonthLabel}
            </span>
          )}
        </div>
        <div>
          <p className="text-xs text-white/75">Spent this month</p>
          <p className="font-mono text-3xl font-medium">{formatINR(expense)}</p>
          <p className="mt-1 text-[11px] text-white/70">
            {formatINR(todaySpent)} today · {todayCount} transaction{todayCount === 1 ? "" : "s"}
          </p>
        </div>
        <MiniChart
          id="mini-spent"
          name="Spent so far"
          color="#ffffff"
          data={cumulative.map((value, i) => ({ label: `${i + 1} ${trends.monthLabel}`, value }))}
        />
      </div>

      <div className={CARD}>
        <div className="flex items-center gap-2.5">
          <IconChip icon={Wallet} />
          <div className="min-w-0">
            <p className="truncate text-xs text-muted-foreground">Income</p>
            <p className="truncate font-mono text-xl font-medium md:text-2xl">{formatINR(income)}</p>
          </div>
        </div>
        <MiniChart
          id="mini-income"
          name="Income"
          color="var(--chart-1)"
          data={trends.months.map((m) => ({ label: m.label, value: m.income }))}
        />
        <p className="text-[11px] text-muted-foreground">
          {trends.months[0].label} to {trends.months.at(-1)?.label}
        </p>
      </div>

      <div className={CARD}>
        <div className="flex items-center gap-2.5">
          <IconChip icon={Scale} />
          <div className="min-w-0">
            <p className="truncate text-xs text-muted-foreground">Net balance</p>
            <p className={cn("truncate font-mono text-xl font-medium md:text-2xl", balance < 0 && "text-destructive")}>
              {formatINR(balance)}
            </p>
          </div>
        </div>
        <MiniChart
          id="mini-net"
          name="Net"
          color="var(--chart-2)"
          data={trends.months.map((m) => ({ label: m.label, value: m.income - m.expense }))}
        />
        <p className="text-[11px] text-muted-foreground">Income minus spending, 6 months</p>
      </div>

      <Link
        href={budget ? "/dashboard/budget" : "/dashboard/settings"}
        className={cn(CARD, "col-span-2 transition-transform hover:-translate-y-0.5 xl:col-span-1")}
      >
        <div className="flex items-center gap-2.5">
          <IconChip icon={PiggyBank} />
          <p className="text-xs text-muted-foreground">Budget</p>
        </div>
        <div className="flex items-center gap-3">
          <Ring
            percent={used ?? 0}
            size={88}
            stroke={9}
            color={used !== null && used >= 95 ? "text-destructive" : used !== null && used >= 80 ? "text-chart-2" : "text-chart-1"}
          >
            <span className="font-mono text-lg font-medium">{used === null ? "—" : `${Math.min(used, 999)}%`}</span>
          </Ring>
          <p className="min-w-0 text-xs text-muted-foreground">
            {!budget ? (
              "Set a monthly budget to track it here"
            ) : budget >= expense ? (
              <>
                <span className="block font-mono text-base font-medium text-foreground">
                  {formatINR(Math.round(budget - expense))}
                </span>
                left · {formatINR(Math.round((budget - expense) / daysLeft))} a day
              </>
            ) : (
              <>
                <span className="block font-mono text-base font-medium text-destructive">
                  {formatINR(Math.round(expense - budget))}
                </span>
                over your {formatINR(budget)} budget
              </>
            )}
          </p>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Day {trends.today} of {trends.daysInMonth}
        </p>
      </Link>
    </div>
  );
}
