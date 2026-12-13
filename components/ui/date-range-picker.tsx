"use client";

import * as React from "react";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { CalendarIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMediaQuery } from "@/hooks/use-media-query";

function toDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  return new Date(y, m - 1, d);
}

function toISO(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

interface DateRangePickerProps {
  /** yyyy-MM-dd */
  from?: string;
  to?: string;
  onChange: (from: string, to: string) => void;
  placeholder?: string;
  className?: string;
  disableFuture?: boolean;
  /** Quick picks shown beside the calendar. */
  presets?: { label: string; from: string; to: string }[];
  /** Highlight the trigger (e.g. when this range is the active filter). */
  active?: boolean;
}

/** shadcn-style range picker: two months side by side, applies once both ends are picked. */
export function DateRangePicker({
  from,
  to,
  onChange,
  placeholder = "Pick a date range",
  className,
  disableFuture,
  presets,
  active,
}: DateRangePickerProps) {
  const [open, setOpen] = React.useState(false);
  const isWide = useMediaQuery("(min-width: 640px)");
  const [range, setRange] = React.useState<DateRange | undefined>({
    from: toDate(from),
    to: toDate(to),
  });

  const label =
    range?.from && range?.to
      ? `${format(range.from, "d MMM yyyy")} – ${format(range.to, "d MMM yyyy")}`
      : range?.from
      ? `${format(range.from, "d MMM yyyy")} – …`
      : placeholder;

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        // Re-sync with the applied range when reopening.
        if (o) setRange({ from: toDate(from), to: toDate(to) });
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex h-9 items-center gap-2 rounded-full border border-input bg-card/60 px-4 text-left text-sm outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
            active ? "border-primary/50 bg-primary/5 font-medium" : "text-muted-foreground",
            className
          )}
        >
          <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="flex max-h-[75dvh] w-auto max-w-[calc(100vw-1rem)] flex-col gap-2 overflow-y-auto rounded-3xl p-3 sm:flex-row" align="start">
        {presets && presets.length > 0 && (
          <div className="flex max-w-[17rem] flex-wrap gap-1 sm:min-w-[130px] sm:flex-col sm:border-r sm:border-border sm:pr-2">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  onChange(p.from, p.to);
                  setOpen(false);
                }}
                className="rounded-full px-3 py-1.5 text-left text-sm transition-colors hover:bg-muted max-sm:bg-muted/60"
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
        <Calendar
          mode="range"
          selected={range}
          defaultMonth={
            isWide
              ? new Date((range?.to ?? new Date()).getFullYear(), (range?.to ?? new Date()).getMonth() - 1, 1)
              : (range?.to ?? new Date())
          }
          numberOfMonths={isWide ? 2 : 1}
          showOutsideDays={false}
          onSelect={(r) => {
            setRange(r);
            if (r?.from && r?.to && r.from.getTime() !== r.to.getTime()) {
              onChange(toISO(r.from), toISO(r.to));
              setOpen(false);
            }
          }}
          disabled={disableFuture ? { after: new Date() } : undefined}
          autoFocus
        />
      </PopoverContent>
    </Popover>
  );
}
