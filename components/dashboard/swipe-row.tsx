"use client";

import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Room the two actions need, in pixels. */
const WIDTH = 88;

/**
 * A list row on a phone: swipe left (or tap) to show its actions, swipe right
 * to put them away. Wider screens show actions on hover, so nothing moves.
 */
export function SwipeRow({
  open,
  onOpenChange,
  actions,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const start = useRef<{ x: number; y: number; swiping: boolean } | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const offset = drag ?? (open ? -WIDTH : 0);

  const end = () => {
    if (drag !== null) onOpenChange(drag < -WIDTH / 2);
    start.current = null;
    setDrag(null);
  };

  return (
    <div className="relative overflow-hidden rounded-2xl">
      <div
        className={cn(
          "absolute inset-y-0 right-0 flex items-center justify-center gap-1 md:hidden",
          !offset && "invisible"
        )}
        style={{ width: WIDTH }}
      >
        {actions}
      </div>
      <div
        onClick={() => onOpenChange(!open)}
        onTouchStart={(e) => {
          const t = e.touches[0];
          start.current = window.matchMedia("(min-width: 768px)").matches
            ? null
            : { x: t.clientX, y: t.clientY, swiping: false };
        }}
        onTouchMove={(e) => {
          const s = start.current;
          if (!s) return;
          const dx = e.touches[0].clientX - s.x;
          const dy = e.touches[0].clientY - s.y;
          if (!s.swiping) {
            if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) start.current = null;
            if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) return;
            s.swiping = true;
          }
          setDrag(Math.max(-WIDTH, Math.min(0, (open ? -WIDTH : 0) + dx)));
        }}
        onTouchEnd={end}
        onTouchCancel={end}
        // Up and down still scrolls the page; sideways comes here.
        className={cn("touch-pan-y", className, drag === null ? "transition-[margin,background-color]" : "transition-none")}
        // Narrowed rather than slid away, so the name stays readable.
        style={offset ? { marginRight: -offset } : undefined}
      >
        {children}
      </div>
    </div>
  );
}
