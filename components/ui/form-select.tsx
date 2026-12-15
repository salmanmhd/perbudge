"use client";

import { ChevronDownIcon } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

export interface FormSelectOption {
  value: string;
  label: string;
}

/**
 * A dropdown for forms. On touch screens it is the phone's own picker, which a
 * bottom sheet can't interfere with; elsewhere it is the shadcn select.
 */
export function FormSelect({
  value,
  onValueChange,
  options,
  id,
  className,
  placeholder,
  "aria-label": ariaLabel,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: FormSelectOption[];
  id?: string;
  className?: string;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const touch = useMediaQuery("(pointer: coarse)");

  if (touch) {
    return (
      <div className="relative">
        <select
          id={id}
          aria-label={ariaLabel}
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          className={cn(
            "h-10 w-full appearance-none rounded-xl border border-input bg-transparent pl-3 pr-9 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
            className
          )}
        >
          {placeholder && !options.some((o) => o.value === value) && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value} className="bg-popover text-popover-foreground">
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 opacity-50" />
      </div>
    );
  }

  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger id={id} aria-label={ariaLabel} className={className}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
