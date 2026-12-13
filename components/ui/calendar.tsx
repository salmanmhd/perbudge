"use client";

import * as React from "react";
import { DayPicker } from "react-day-picker";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";

import { cn } from "@/lib/utils";

export type CalendarProps = React.ComponentProps<typeof DayPicker>;

const NAV_BUTTON =
  "flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground aria-disabled:opacity-30";

/**
 * Calendar styled with the app's own tokens. The library stylesheet is left out
 * on purpose: its blue defaults override the theme.
 */
export function Calendar({ className, classNames, showOutsideDays = true, ...props }: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("p-1", className)}
      classNames={{
        months: "relative flex flex-col gap-5 sm:flex-row",
        month: "space-y-2",
        month_caption: "flex h-8 items-center px-1.5",
        caption_label: "text-sm font-medium",
        nav: "absolute top-0 right-0 z-10 flex gap-1",
        button_previous: NAV_BUTTON,
        button_next: NAV_BUTTON,
        month_grid: "border-collapse",
        weekday: "h-8 w-9 text-center text-[11px] font-normal text-muted-foreground",
        day: "h-10 w-9 p-0 text-center text-sm",
        day_button:
          "mx-auto flex h-9 w-9 items-center justify-center rounded-full tabular-nums transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none",
        today: "[&>button]:ring-1 [&>button]:ring-primary/70",
        selected:
          "[&>button]:bg-primary [&>button]:font-medium [&>button]:text-primary-foreground [&>button]:hover:bg-primary",
        range_start: "rounded-l-full bg-primary/15",
        range_end: "rounded-r-full bg-primary/15",
        range_middle:
          "bg-primary/15 [&>button]:!bg-transparent [&>button]:!font-normal [&>button]:!text-foreground [&>button]:hover:!bg-primary/25",
        outside: "text-muted-foreground/45",
        disabled: "text-muted-foreground/30",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) => {
          const Icon =
            orientation === "left"
              ? ChevronLeft
              : orientation === "right"
                ? ChevronRight
                : orientation === "up"
                  ? ChevronUp
                  : ChevronDown;
          return <Icon className="h-4 w-4" />;
        },
      }}
      {...props}
    />
  );
}
