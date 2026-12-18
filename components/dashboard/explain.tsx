"use client";

import { Info } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/**
 * A small (i) beside a figure. Tapping it says what the number includes and
 * leaves out, so a total can be checked against a statement.
 */
export function Explain({ title, children, className, onHero }: { title: string; children: React.ReactNode; className?: string; onHero?: boolean }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`What ${title} includes`}
          className={cn(
            "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors",
            onHero ? "text-white/70 hover:text-white" : "text-muted-foreground/70 hover:text-foreground",
            className
          )}
        >
          <Info className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-1.5 rounded-2xl p-3.5 text-xs leading-relaxed">
        <p className="text-sm font-medium">{title}</p>
        <div className="space-y-1.5 text-muted-foreground">{children}</div>
      </PopoverContent>
    </Popover>
  );
}
