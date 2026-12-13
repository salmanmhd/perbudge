import { Suspense } from "react";
import Link from "next/link";
import { getAllTransactions } from "@/lib/actions/transaction-list";
import { getPeriodSummary } from "@/lib/actions/summary";
import { getMyMonthlySummary } from "@/lib/actions/monthly-summary";
import { isFinishedMonth } from "@/lib/monthly-ai-summary";
import { parseHidden } from "@/lib/hidden-categories";
import { parseTransactionSort } from "@/lib/transaction-sort";
import { TransactionTable } from "@/components/dashboard/transaction-table";
import { TransactionFilters } from "@/components/dashboard/transaction-filters";
import { PeriodPicker } from "@/components/dashboard/period-picker";
import { SummaryView } from "@/components/dashboard/summary-view";
import { AiMonthSummary } from "@/components/dashboard/ai-month-summary";
import { Button } from "@/components/ui/button";
import { PlusCircle } from "lucide-react";
import { PendingNavProvider } from "@/components/dashboard/pending-nav";
import { ResultsBar } from "@/components/dashboard/results-bar";

interface PageProps {
  searchParams: Promise<{
    type?: string;
    search?: string;
    page?: string;
    hide?: string;
    month?: string;
    from?: string;
    to?: string;
    cat?: string;
    sort?: string;
    dir?: string;
  }>;
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Transactions + summary in one place. Defaults to the current month; the
 * period picker switches to any month or date range.
 */
export default async function TransactionsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const now = new Date();
  const hide = parseHidden(params.hide);
  const sort = parseTransactionSort(params.sort, params.dir);

  let from: string;
  let to: string;
  let mode: "month" | "range";
  let month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;

  if (params.from && params.to && DATE_RE.test(params.from) && DATE_RE.test(params.to)) {
    mode = "range";
    [from, to] = params.from <= params.to ? [params.from, params.to] : [params.to, params.from];
  } else {
    mode = "month";
    if (params.month && /^\d{4}-\d{2}$/.test(params.month)) month = params.month;
    const [y, m] = month.split("-").map(Number);
    from = ymd(new Date(y, m - 1, 1));
    to = ymd(new Date(y, m, 0));
  }

  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const showAi = mode === "month" && isFinishedMonth(month, now);

  const [summary, data, aiText] = await Promise.all([
    getPeriodSummary(from, to, hide),
    getAllTransactions({
      type: params.type,
      search: params.search,
      from: new Date(fy, fm - 1, fd),
      to: new Date(ty, tm - 1, td, 23, 59, 59, 999),
      hide,
      categoryExact: params.cat?.slice(0, 60) || undefined,
      page: params.page ? Math.max(1, Number(params.page) || 1) : 1,
      limit: 25,
      sort,
    }),
    showAi ? getMyMonthlySummary(month) : Promise.resolve(null),
  ]);

  const [my, mm] = month.split("-").map(Number);
  const monthLabel = new Date(my, mm - 1, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

  return (
    <div className="p-4 pt-6 md:p-8 max-w-[1000px] mx-auto w-full space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Transactions</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Every transaction, with a summary for any month or date range.
          </p>
        </div>
        <Link href="/dashboard/add">
          <Button className="gap-2 rounded-full">
            <PlusCircle className="h-4 w-4" />
            Add New
          </Button>
        </Link>
      </div>

      <PendingNavProvider>
      <div className="space-y-6">
      <Suspense fallback={null}>
        <PeriodPicker mode={mode} month={month} from={from} to={to} />
      </Suspense>

      {showAi && <AiMonthSummary key={month} month={month} monthLabel={monthLabel} initialText={aiText} />}

      {summary && <SummaryView s={summary} />}

      <div id="all-transactions" className="space-y-3 scroll-mt-4">
        <h2 className="font-semibold">
          All transactions{" "}
          <span className="text-muted-foreground font-normal text-sm">({data.total})</span>
        </h2>
        <Suspense fallback={null}>
          <TransactionFilters />
        </Suspense>
        <Suspense fallback={null}>
          <ResultsBar
            count={data.total}
            income={data.totals.income}
            expense={data.totals.expense}
            search={params.search}
            category={params.cat}
          />
        </Suspense>
        <TransactionTable
          transactions={data.transactions}
          total={data.total}
          totalPages={data.totalPages ?? 1}
          currentPage={data.currentPage ?? 1}
          sort={sort}
        />
      </div>
      </div>
      </PendingNavProvider>
    </div>
  );
}
