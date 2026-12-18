import { Suspense } from "react";
import Link from "next/link";
import { getAllTransactions } from "@/lib/actions/transaction-list";
import { getPeriodSummary, getRecordRange } from "@/lib/actions/summary";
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
import { FileUp, List, PlusCircle } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { formatINR } from "@/lib/finance";
import { istDateKey, istRange } from "@/lib/time";
import { PendingNavProvider } from "@/components/dashboard/pending-nav";
import { ResultsBar } from "@/components/dashboard/results-bar";

interface PageProps {
  searchParams: Promise<{
    type?: string;
    search?: string;
    page?: string;
    hide?: string;
    month?: string;
    year?: string;
    view?: string;
    from?: string;
    to?: string;
    cat?: string;
    sort?: string;
    dir?: string;
    batch?: string;
    link?: string;
    account?: string;
  }>;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Transactions + summary in one place. Defaults to the current month; the
 * period picker switches to any month, a year, all time or a date range.
 */
export default async function TransactionsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const now = new Date();
  const hide = parseHidden(params.hide);
  const sort = parseTransactionSort(params.sort, params.dir);

  let from: string;
  let to: string;
  let mode: "month" | "year" | "all" | "range";
  let month = istDateKey().slice(0, 7);
  let year = istDateKey().slice(0, 4);

  if (params.from && params.to && DATE_RE.test(params.from) && DATE_RE.test(params.to)) {
    mode = "range";
    [from, to] = params.from <= params.to ? [params.from, params.to] : [params.to, params.from];
  } else if (params.view === "all") {
    mode = "all";
    ({ from, to } = await getRecordRange());
  } else if (params.year && /^\d{4}$/.test(params.year)) {
    mode = "year";
    year = params.year;
    from = `${year}-01-01`;
    to = `${year}-12-31`;
  } else {
    mode = "month";
    if (params.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month)) month = params.month;
    const [y, m] = month.split("-").map(Number);
    from = `${month}-01`;
    to = `${month}-${new Date(Date.UTC(y, m, 0)).getUTCDate()}`;
  }

  const range = istRange(from, to);
  const showAi = mode === "month" && isFinishedMonth(month, now);

  const [summary, data, aiText] = await Promise.all([
    getPeriodSummary(from, to, hide),
    getAllTransactions({
      type: params.type,
      search: params.search,
      from: range.from,
      to: range.to,
      hide,
      categoryExact: params.cat?.slice(0, 60) || undefined,
      page: params.page ? Math.max(1, Number(params.page) || 1) : 1,
      limit: 25,
      sort,
      batch: params.batch,
      link: params.link,
      account: params.account,
    }),
    showAi ? getMyMonthlySummary(month) : Promise.resolve(null),
  ]);

  const [my, mm] = month.split("-").map(Number);
  const monthLabel = new Date(my, mm - 1, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

  const periodLabel = { month: `in ${monthLabel}`, year: `in ${year}`, all: "in all", range: "in this period" }[mode];

  return (
    <div className="app-page">
      <PageHeader
        icon={List}
        eyebrow="Transactions"
        title={
          summary && summary.expense > 0
            ? `You spent ${formatINR(summary.expense)} ${periodLabel}`
            : "Every transaction, in one place"
        }
        subtitle="With a summary for any month, year or all time."
      >
        <Button asChild variant="outline" className="h-10 gap-2 rounded-full px-5">
          <Link href="/dashboard/import">
            <FileUp className="h-4 w-4" />
            Import
          </Link>
        </Button>
        <Link href="/dashboard/add">
          <Button className="h-10 gap-2 rounded-full px-5">
            <PlusCircle className="h-4 w-4" />
            Add New
          </Button>
        </Link>
      </PageHeader>

      <PendingNavProvider>
      <div className="space-y-4">
      <Suspense fallback={null}>
        <PeriodPicker mode={mode} month={month} year={year} from={from} to={to} />
      </Suspense>

      {showAi && <AiMonthSummary key={month} month={month} monthLabel={monthLabel} initialText={aiText} />}

      {summary && <SummaryView s={summary} />}

      <div id="all-transactions" className="space-y-3 scroll-mt-4">
        <h2 className="text-base font-medium">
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
            upload={Boolean(params.batch)}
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
