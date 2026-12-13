import { CategoryIcon } from "@/components/category-icon";
import { formatINR } from "@/lib/finance";
import type { CategoryChange } from "@/lib/actions/dashboard-data";

/** Two bars per category say more than a percentage like "up 4595%". */
export function CategoryComparison({ rows }: { rows: CategoryChange[] }) {
  const shown = rows.slice(0, 5);
  const max = Math.max(1, ...shown.flatMap((r) => [r.now, r.before]));

  return (
    <section className="translucent-surface p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-medium">Where spending changed</h2>
        <p className="flex gap-3 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-chart-1" /> This month
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-muted-foreground/40" /> Same days last month
          </span>
        </p>
      </div>
      {shown.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No spending to compare yet.</p>
      ) : (
        <ul className="mt-4 space-y-4">
          {shown.map((r) => {
            const diff = r.now - r.before;
            return (
              <li key={r.name}>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2 capitalize">
                    <CategoryIcon name={r.name} colored className="h-4 w-4 shrink-0" />
                    <span className="truncate">{r.name}</span>
                  </span>
                  <span className="shrink-0 font-mono">
                    {formatINR(Math.round(r.now))}
                    <span
                      className={
                        diff > 0
                          ? "ml-2 text-xs text-amber-600 dark:text-amber-400"
                          : "ml-2 text-xs text-emerald-600 dark:text-emerald-300"
                      }
                    >
                      {diff > 0 ? "+" : "−"}
                      {formatINR(Math.round(Math.abs(diff)))}
                    </span>
                  </span>
                </div>
                <div className="mt-1.5 space-y-1" aria-label={`Last month ${formatINR(Math.round(r.before))}`}>
                  <div className="h-2 rounded-full bg-chart-1" style={{ width: `${Math.max((r.now / max) * 100, 1)}%` }} />
                  <div className="h-1.5 rounded-full bg-muted-foreground/35" style={{ width: `${Math.max((r.before / max) * 100, 1)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
