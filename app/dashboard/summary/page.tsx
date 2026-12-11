import { getPeriodSummary } from "@/lib/actions/summary";
import { PeriodPicker } from "@/components/dashboard/period-picker";
import { SummaryView } from "@/components/dashboard/summary-view";

interface PageProps {
  searchParams: Promise<{ month?: string; from?: string; to?: string }>;
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default async function SummaryPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const now = new Date();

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

  const summary = await getPeriodSummary(from, to);

  return (
    <div className="p-4 pt-6 md:p-8 max-w-[1000px] mx-auto w-full space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Summary</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Income, spending and where it went, for any month or date range.
        </p>
      </div>
      <PeriodPicker mode={mode} month={month} from={from} to={to} />
      {summary ? (
        <SummaryView s={summary} />
      ) : (
        <p className="text-sm text-muted-foreground">Sign in to see your summary.</p>
      )}
    </div>
  );
}
