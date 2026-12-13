import {
  getSummaryMetrics,
  getRecentTransactions,
  getCategoryBreakdown,
  getTodaySummary,
  getDailySpendingChart,
  getUserBudget,
  getOverviewTrends,
} from "@/lib/actions/dashboard-data";
import { getMonthlyEmiTotal } from "@/lib/actions/loans";
import { getAccounts } from "@/lib/actions/accounts";
import { getLedger } from "@/lib/actions/ledger";
import { getSpendingInsights } from "@/lib/actions/spending-insights";
import { SpendingInsights } from "@/components/dashboard/spending-insights";
import { StatCards } from "@/components/dashboard/stat-cards";
import { RecentTransactions } from "@/components/dashboard/recent-transactions";
import { SpendingTrend } from "@/components/dashboard/spending-trend";
import { CategoryDonut } from "@/components/dashboard/category-donut";
import { MoneyMap } from "@/components/dashboard/money-map";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, LayoutDashboard, Sparkles } from "lucide-react";
import { AI_NAME } from "@/lib/ai/persona";
import { formatINR } from "@/lib/finance";
import { IST_TIMEZONE } from "@/lib/time";

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export default async function DashboardPage() {
  const [
    metrics,
    recentTransactions,
    categoryData,
    todaySummary,
    dailySpending,
    monthlyBudget,
    emiTotal,
    accounts,
    personalLedger,
    clientLedger,
    spendingInsights,
    trends,
  ] = await Promise.all([
    getSummaryMetrics(),
    getRecentTransactions(5),
    getCategoryBreakdown(),
    getTodaySummary(),
    getDailySpendingChart(),
    getUserBudget(),
    getMonthlyEmiTotal(),
    getAccounts(),
    getLedger("personal"),
    getLedger("client"),
    getSpendingInsights(),
    getOverviewTrends(),
  ]);

  const cardsDue = accounts
    .filter((a) => a.type === "credit_card")
    .reduce((s, c) => s + (c.cycleSpend || 0), 0);
  const receivable = personalLedger.totalReceivable + clientLedger.totalReceivable;
  const payable = personalLedger.totalPayable + clientLedger.totalPayable;

  // Compare like with like: this month so far against the same days last month.
  const soFar = sum(trends.thisMonth);
  const lastSoFar = sum(trends.lastMonth.slice(0, trends.today));
  const change = soFar > 0 && lastSoFar > 0 ? ((soFar - lastSoFar) / lastSoFar) * 100 : null;

  const headline =
    change === null
      ? soFar > 0
        ? `You've spent ${formatINR(soFar)} in ${trends.monthLabel}`
        : `Nothing spent yet in ${trends.monthLabel}`
      : Math.abs(change) < 3
        ? "Your spending is level with last month"
        : change > 100
          ? "Spending has more than doubled since last month"
          : `Spending is ${change < 0 ? "down" : "up"} ${Math.abs(Math.round(change))}% this month`;

  const today = new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "long",
    timeZone: IST_TIMEZONE,
  }).format(new Date());

  return (
    <div className="app-page">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-1">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <LayoutDashboard className="h-3.5 w-3.5" /> Overview
          </p>
          <h1 className="mt-2 text-2xl leading-tight font-normal tracking-tight text-balance md:text-4xl">
            {headline}
          </h1>
          {change !== null && (
            <p className="mt-1 text-sm text-muted-foreground">
              {formatINR(soFar)} so far, against {formatINR(lastSoFar)} by day {trends.today} of{" "}
              {trends.lastMonthLabel}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs font-medium">
          <span className="flex h-10 items-center gap-2 rounded-full bg-card/70 px-4 ring-1 ring-border/70">
            <CalendarDays className="h-4 w-4 text-muted-foreground" /> {today}
          </span>
          <Link
            href="/dashboard/ask-ai"
            className="flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
          >
            <Sparkles className="h-4 w-4" /> Ask {AI_NAME}
          </Link>
        </div>
      </header>

      <StatCards
        expense={metrics.expense}
        income={metrics.income}
        balance={metrics.balance}
        todaySpent={todaySummary.totalSpent}
        todayCount={todaySummary.transactionCount}
        budget={monthlyBudget}
        expenseChange={change}
        trends={trends}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <SpendingTrend trends={trends} daily={dailySpending} budget={monthlyBudget} />
        </div>
        <section className="min-w-0 translucent-surface p-4 md:p-5">
          <h2 className="text-base font-medium">Where money goes</h2>
          <p className="mb-2 text-xs text-muted-foreground">{trends.monthLabel} expenses by category</p>
          <CategoryDonut data={categoryData} />
        </section>
      </div>

      <MoneyMap emiTotal={emiTotal} cardsDue={cardsDue} receivable={receivable} payable={payable} />

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="min-w-0 translucent-surface p-4 md:p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-medium">Recent transactions</h2>
              <p className="text-xs text-muted-foreground">Your latest activity</p>
            </div>
            <Link
              href="/dashboard/transactions"
              aria-label="View all transactions"
              title="View all transactions"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
          <RecentTransactions transactions={recentTransactions} />
        </section>
        {spendingInsights.length > 0 && <SpendingInsights insights={spendingInsights} limit={4} />}
      </div>
    </div>
  );
}
