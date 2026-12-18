import Link from "next/link";
import { cn } from "@/lib/utils";
import { Explain } from "@/components/dashboard/explain";
import type { CoverageStatus, MonthCoverage } from "@/lib/data/import-coverage";

const STATUS: Record<CoverageStatus, { label: string; cls: string }> = {
  imported: { label: "Imported", cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
  in_review: { label: "In review", cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
  entered: { label: "Entered by hand", cls: "bg-primary/10 text-primary" },
  missing: { label: "No records", cls: "bg-muted text-muted-foreground" },
};

const monthLabel = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
};

function Row({ c }: { c: MonthCoverage }) {
  const s = STATUS[c.status];
  const bits =
    c.status === "imported"
      ? [`${c.imported} added`, c.skipped ? `${c.skipped} already there` : null, c.excluded ? `${c.excluded} left out` : null].filter(Boolean)
      : c.status === "in_review"
        ? [`${c.toReview} to review`]
        : c.status === "entered"
          ? [`${c.transactions} ${c.transactions === 1 ? "entry" : "entries"}`]
          : [];
  const inner = (
    <div className="flex items-center gap-3 p-3.5">
      <span className="w-20 shrink-0 text-sm font-medium">{monthLabel(c.month)}</span>
      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", s.cls)}>{s.label}</span>
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{bits.join(" · ")}</span>
      {c.transactions > 0 && <span className="shrink-0 font-mono text-xs text-muted-foreground">{c.transactions}</span>}
    </div>
  );
  return c.transactions > 0 ? (
    <Link href={`/dashboard/transactions?month=${c.month}`} className="block transition-colors hover:bg-muted/40">
      {inner}
    </Link>
  ) : (
    inner
  );
}

/** Month by month: is it imported, still in review, entered by hand, or empty. */
export function ImportCoverage({ months }: { months: MonthCoverage[] }) {
  if (!months.length) return null;
  const first = months.slice(0, 6);
  const rest = months.slice(6);
  const gaps = months.filter((m) => m.status === "missing").length;
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-medium">Months covered</h2>
        <Explain title="Months covered">
          <p>Each month is Imported (a file was imported for it), In review (rows from a file are still open), Entered by hand (records from adding or Telegram only) or No records.</p>
          <p>The numbers beside Imported are what that upload added, what was already there, and what you left out. Tap a month to see its records.</p>
        </Explain>
        {gaps > 0 && <span className="ml-auto text-xs text-muted-foreground">{gaps} with no records</span>}
      </div>
      <div className="divide-y divide-border overflow-hidden translucent-surface">
        {first.map((c) => (
          <Row key={c.month} c={c} />
        ))}
        {rest.length > 0 && (
          <details className="group">
            <summary className="cursor-pointer list-none p-3.5 text-center text-xs text-muted-foreground hover:text-foreground">
              <span className="group-open:hidden">Show {rest.length} earlier</span>
              <span className="hidden group-open:inline">Show fewer</span>
            </summary>
            <div className="divide-y divide-border border-t border-border">
              {rest.map((c) => (
                <Row key={c.month} c={c} />
              ))}
            </div>
          </details>
        )}
      </div>
    </section>
  );
}
