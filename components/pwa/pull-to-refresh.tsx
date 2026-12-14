"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";

/** How far the indicator has to travel before letting go reloads. */
const TRIGGER = 70;

/** Pull down at the top of a page to load fresh figures, like a phone app. */
export function PullToRefresh() {
  const router = useRouter();
  // The chat scrolls inside itself, so a pull there means reading back.
  const off = usePathname() === "/dashboard/ask-ai";
  const [pull, setPull] = useState(0);
  const [refreshing, startRefresh] = useTransition();
  const distance = useRef(0);

  useEffect(() => {
    if (off) return;
    let start: { x: number; y: number } | null = null;
    const set = (value: number) => {
      distance.current = value;
      setPull(value);
    };
    /** False inside a sheet, or a box that can itself scroll back up. */
    const atTop = (target: EventTarget | null) => {
      if (window.scrollY > 0 || document.body.style.overflow === "hidden") return false;
      for (let el = target as Element | null; el && el !== document.body; el = el.parentElement) {
        if (el.scrollTop > 0 || el.getAttribute("role") === "dialog") return false;
      }
      return true;
    };
    const onStart = (e: TouchEvent) => {
      start = e.touches.length === 1 && atTop(e.target) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      // A sideways or upward swipe is something else.
      if (!distance.current && (dy < 8 || Math.abs(dx) > dy)) {
        if (Math.abs(dx) > 8 || dy < -8) start = null;
        return;
      }
      set(Math.max(0, Math.min(dy * 0.5, TRIGGER + 30)));
    };
    const onEnd = () => {
      if (distance.current >= TRIGGER) startRefresh(() => router.refresh());
      start = null;
      set(0);
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [off, router]);

  const shown = refreshing ? TRIGGER : pull;
  if (!shown) return null;
  const Icon = refreshing ? Loader2 : RefreshCw;
  return (
    <div
      aria-live="polite"
      aria-label={refreshing ? "Refreshing" : undefined}
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center"
      style={{ transform: `translateY(${shown - 40}px)` }}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-full border border-border/60 bg-card shadow-md">
        <Icon
          className={refreshing ? "h-4 w-4 animate-spin text-primary" : "h-4 w-4 text-primary"}
          style={refreshing ? undefined : { transform: `rotate(${pull * 4}deg)`, opacity: pull >= TRIGGER ? 1 : 0.5 }}
        />
      </span>
    </div>
  );
}
