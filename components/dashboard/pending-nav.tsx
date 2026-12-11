"use client";

import { createContext, useContext, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

type Ctx = { push: (url: string, opts?: { replace?: boolean }) => void; pending: boolean };
const PendingNavContext = createContext<Ctx | null>(null);

/**
 * Wraps a page whose filters change the URL. Navigations go through a
 * transition, so the old content stays (dimmed, with a progress bar) until the
 * new data has arrived instead of the page looking stuck.
 */
export function PendingNavProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const push: Ctx["push"] = (url, opts) =>
    startTransition(() => {
      if (opts?.replace) router.replace(url, { scroll: false });
      else router.push(url, { scroll: false });
    });

  return (
    <PendingNavContext.Provider value={{ push, pending }}>
      {pending && (
        <>
          <div className="fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden bg-primary/20">
            <div className="h-full w-1/3 animate-[pending-bar_1s_ease-in-out_infinite] bg-primary" />
          </div>
          <div className="fixed top-4 left-1/2 z-[60] -translate-x-1/2 md:left-[calc(50%+2rem)]">
            <div className="flex items-center gap-2 rounded-full border border-border/60 bg-background/95 px-3 py-1.5 text-xs font-medium shadow-md backdrop-blur">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> Loading…
            </div>
          </div>
        </>
      )}
      <div
        aria-busy={pending}
        className={`transition-opacity duration-200 ${pending ? "pointer-events-none opacity-50" : ""}`}
      >
        {children}
      </div>
    </PendingNavContext.Provider>
  );
}

/** Navigate with the page's loading state; falls back to a plain push outside the provider. */
export function usePendingNav(): Ctx {
  const ctx = useContext(PendingNavContext);
  const router = useRouter();
  return (
    ctx ?? {
      pending: false,
      push: (url, opts) => (opts?.replace ? router.replace(url) : router.push(url)),
    }
  );
}
