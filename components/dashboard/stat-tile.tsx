import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Explain } from "@/components/dashboard/explain";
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
  stack,
  info,
  href,
  className,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  hero?: boolean;
  tone?: keyof typeof TONE;
  /** Puts the icon above the number on phones, for amounts that can run into lakhs. */
  stack?: boolean;
  /** What the figure includes and leaves out. Shown from a small (i) beside the label. */
  info?: { title: string; body: React.ReactNode };
  /** Opens the records behind the figure. */
  href?: string;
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
      <div className={cn("flex gap-2.5", stack ? "flex-col items-start sm:flex-row sm:items-center" : "items-center")}>
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1",
            hero ? "ring-white/30" : "ring-border"
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 max-w-full">
          <div className="flex items-center gap-1">
            <p className={cn("truncate text-xs", hero ? "text-white/75" : "text-muted-foreground")}>{label}</p>
            {info && (
              <Explain title={info.title} onHero={hero}>
                {info.body}
              </Explain>
            )}
          </div>
          {(() => {
            const figure = (
              <p
                className={cn(
                  "truncate font-mono font-medium md:text-2xl",
                  // Crores still have to fit half a phone's width.
                  stack && typeof value === "string" && value.length > 11 ? "text-base sm:text-xl" : "text-xl",
                  !hero && tone && TONE[tone]
                )}
              >
                {value}
              </p>
            );
            return href ? (
              <Link href={href} className="block underline-offset-4 hover:underline" aria-label={`${label}: see the records`}>
                {figure}
              </Link>
            ) : (
              figure
            );
          })()}
        </div>
      </div>
      {children}
      {sub && <p className={cn("text-[11px]", hero ? "text-white/75" : "text-muted-foreground")}>{sub}</p>}
    </div>
  );
}
