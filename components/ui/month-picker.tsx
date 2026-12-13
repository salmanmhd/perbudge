"use client";

import * as React from "react";
import { CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

interface MonthPickerProps {
  /** yyyy-MM */
  value: string;
  onChange: (value: string) => void;
  /** yyyy-MM; later months are disabled */
  max?: string;
  className?: string;
}

/** Month picker in the shadcn popover style: year header + 12-month grid. */
export function MonthPicker({ value, onChange, max, className }: MonthPickerProps) {
  const [vy, vm] = value.split("-").map(Number);
  const [open, setOpen] = React.useState(false);
  const [year, setYear] = React.useState(vy);
  const [maxY, maxM] = max ? max.split("-").map(Number) : [Infinity, 12];

  const label = new Date(vy, vm - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setYear(vy);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex h-9 min-w-[150px] items-center justify-center gap-2 rounded-full border border-input bg-card/60 px-4 text-sm font-medium outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
            className
          )}
        >
          <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 rounded-3xl p-3" align="start">
        <div className="flex items-center justify-between mb-2">
          <Button variant="ghost" size="icon" aria-label="Previous year" onClick={() => setYear((y) => y - 1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm font-semibold">{year}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next year"
            disabled={year >= maxY}
            onClick={() => setYear((y) => y + 1)}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {MONTHS.map((name, i) => {
            const m = i + 1;
            const selected = year === vy && m === vm;
            const disabled = year > maxY || (year === maxY && m > maxM);
            return (
              <Button
                key={name}
                size="sm"
                variant={selected ? "default" : "ghost"}
                disabled={disabled}
                onClick={() => {
                  onChange(`${year}-${String(m).padStart(2, "0")}`);
                  setOpen(false);
                }}
              >
                {name}
              </Button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
