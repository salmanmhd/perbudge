"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Shows one section of a page at a time. A section stays mounted once opened,
 * so switching back doesn't load it again.
 */
export function SectionTabs({ tabs }: { tabs: { label: string; content: React.ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0].label);
  const [seen, setSeen] = useState([tabs[0].label]);

  return (
    <div className="space-y-4">
      <div role="tablist" className="flex w-full gap-1 rounded-full bg-muted p-1 sm:w-fit">
        {tabs.map((t) => (
          <button
            key={t.label}
            type="button"
            role="tab"
            aria-selected={active === t.label}
            onClick={() => {
              setActive(t.label);
              setSeen((s) => (s.includes(t.label) ? s : [...s, t.label]));
            }}
            className={cn(
              "flex-1 rounded-full px-5 py-2 text-sm font-medium whitespace-nowrap transition-colors sm:flex-none",
              active === t.label ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs
        .filter((t) => seen.includes(t.label))
        .map((t) => (
          <div key={t.label} role="tabpanel" hidden={active !== t.label} className="space-y-4">
            {t.content}
          </div>
        ))}
    </div>
  );
}
