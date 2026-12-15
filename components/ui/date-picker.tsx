"use client";

import * as React from "react";
import { format } from "date-fns";
import { CalendarIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useMediaQuery } from "@/hooks/use-media-query";

interface DatePickerProps {
  /** ISO date string (yyyy-MM-dd) */
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  /** Disable dates after today */
  disableFuture?: boolean;
  id?: string;
}

function toDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  return new Date(y, m - 1, d);
}

function toISO(date: Date): string {
  // Local date → yyyy-MM-dd, avoiding timezone shifts.
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function DatePicker({
  value,
  onChange,
  placeholder = "Pick a date",
  className,
  disableFuture,
  id,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const touch = useMediaQuery("(pointer: coarse)");
  const selected = toDate(value);

  // Touch screens get the phone's own date picker: a calendar popup inside a
  // bottom sheet can lose the tap to the sheet.
  if (touch) {
    return (
      <div className="relative">
        <CalendarIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="date"
          id={id}
          value={value ?? ""}
          max={disableFuture ? toISO(new Date()) : undefined}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          className={cn(
            "h-11 w-full rounded-xl border border-input bg-transparent pl-9 pr-3 text-left text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
            className
          )}
        />
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          className={cn(
            "flex h-11 w-full items-center gap-2.5 rounded-xl border border-input bg-transparent px-3 text-left text-sm outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
            !selected && "text-muted-foreground",
            className
          )}
        >
          <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
          {selected ? format(selected, "EEE, d MMM yyyy") : placeholder}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto rounded-3xl p-3" align="start">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected}
          onSelect={(date) => {
            if (date) {
              onChange(toISO(date));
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
