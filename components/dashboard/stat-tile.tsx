import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const TONE = {
  good: "text-emerald-600 dark:text-emerald-300",
  bad: "text-destructive",
  warn: "text-amber-600 dark:text-amber-400",
} as const;

/** One headline number. `hero` is the filled teal version (use once per screen). */
export function StatTile({
  icon: Icon,
  label,
  value,
  sub,
  hero,
  tone,
  className,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  hero?: boolean;
  tone?: keyof typeof TONE;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col justify-between gap-3 p-4 md:p-5",
        hero ? "hero-teal rounded-3xl" : "translucent-surface",
        className
      )}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1",
            hero ? "ring-white/30" : "ring-border"
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className={cn("truncate text-xs", hero ? "text-white/75" : "text-muted-foreground")}>{label}</p>
          <p className={cn("truncate font-mono text-xl font-medium md:text-2xl", !hero && tone && TONE[tone])}>
            {value}
          </p>
        </div>
      </div>
      {children}
      {sub && <p className={cn("text-[11px]", hero ? "text-white/75" : "text-muted-foreground")}>{sub}</p>}
    </div>
  );
}
