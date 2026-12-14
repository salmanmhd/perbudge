import { Skeleton } from "@/components/ui/skeleton";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** The shape of a page while it loads, so a tap is answered at once. */
export function PageSkeleton({ tiles = 0, cards = 0, rows = 0 }: { tiles?: number; cards?: number; rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="app-page">
      <div className="space-y-2 pb-1">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-9 w-72 max-w-full" />
      </div>
      {tiles > 0 && (
        <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
          {range(tiles).map((i) => (
            <Skeleton key={i} className="h-32 rounded-3xl" />
          ))}
        </div>
      )}
      {cards > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {range(cards).map((i) => (
            <Skeleton key={i} className="h-48 rounded-3xl" />
          ))}
        </div>
      )}
      {rows > 0 && (
        <div className="translucent-surface space-y-4 p-5">
          {range(rows).map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-3.5 w-2/5" />
                <Skeleton className="h-3 w-1/4" />
              </div>
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
