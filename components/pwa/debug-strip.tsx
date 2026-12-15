"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/*
 * A temporary diagnostic for "the page behind a sheet keeps changing in the
 * installed app". Off unless switched on: open any dashboard page with
 * `?debug=1` (and `?debug=0` to switch off). It writes what the app is doing
 * to a strip at the top of the screen: page changes with what asked for them,
 * taps, reloads and the app leaving or returning.
 */
const FLAG = "perbudge-debug";
const LOG = "perbudge-debug-log";
const MAX = 40;

const stamp = () => {
  const d = new Date();
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
};

/** The calling code, without this file's own frames. */
const caller = () =>
  (new Error().stack ?? "")
    .split("\n")
    .slice(2, 5)
    .map((l) => l.replace(/https?:\/\/[^/]+/, "").replace(/\?.*?(:\d+)/, "$1").trim().slice(0, 70))
    .join(" < ");

const describe = (el: EventTarget | null) => {
  if (!(el instanceof Element)) return "?";
  const link = el.closest("a");
  const text = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 22);
  return `${el.tagName.toLowerCase()}${text ? ` "${text}"` : ""}${link ? ` -> ${link.getAttribute("href")}` : ""}`;
};

/** A switch for the strip, for an installed app that has no address bar. */
export function DebugToggle({ className = "" }: { className?: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    queueMicrotask(() => setOn(localStorage.getItem(FLAG) === "1"));
  }, []);
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        if (on) localStorage.removeItem(FLAG);
        else localStorage.setItem(FLAG, "1");
        window.location.reload();
      }}
    >
      Diagnostics: {on ? "on (tap to turn off)" : "off (tap to turn on)"}
    </button>
  );
}

export function DebugStrip() {
  const pathname = usePathname();
  const [on, setOn] = useState(false);
  const [lines, setLines] = useState<string[]>([]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("debug");
    if (q === "1") localStorage.setItem(FLAG, "1");
    if (q === "0") localStorage.removeItem(FLAG);
    const enabled = localStorage.getItem(FLAG) === "1";
    queueMicrotask(() => setOn(enabled));
    if (!enabled) return;

    let kept: string[] = [];
    try {
      kept = JSON.parse(sessionStorage.getItem(LOG) ?? "[]");
    } catch {}
    const add = (text: string) => {
      kept = [...kept, `${stamp()} ${text}`].slice(-MAX);
      try {
        sessionStorage.setItem(LOG, JSON.stringify(kept));
      } catch {}
      setLines(kept);
    };

    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const standalone = window.matchMedia("(display-mode: standalone)").matches;
    add(`LOAD ${nav?.type ?? "?"} ${location.pathname} standalone=${standalone}`);

    const push = history.pushState.bind(history);
    const replace = history.replaceState.bind(history);
    history.pushState = (...args: Parameters<History["pushState"]>) => {
      add(`pushState ${String(args[2])} | ${caller()}`);
      return push(...args);
    };
    history.replaceState = (...args: Parameters<History["replaceState"]>) => {
      add(`replaceState ${String(args[2])} | ${caller()}`);
      return replace(...args);
    };

    const onTap = (e: Event) => {
      const t = e instanceof TouchEvent ? e.touches[0] : (e as MouseEvent);
      add(`${e.type} @${Math.round(t?.clientX ?? 0)},${Math.round(t?.clientY ?? 0)} ${describe(e.target)}`);
    };
    const on_ = (name: string, target: EventTarget, fn: (e: Event) => void, capture = true) => {
      target.addEventListener(name, fn, capture);
      return () => target.removeEventListener(name, fn, capture);
    };

    type NavEvent = Event & { destination?: { url: string }; navigationType?: string; userInitiated?: boolean };
    const navigation = (window as unknown as { navigation?: EventTarget }).navigation;
    const offs = [
      on_("touchstart", document, onTap),
      on_("pointercancel", document, (e) => add(`pointercancel ${describe(e.target)}`)),
      on_("gotpointercapture", document, (e) => add(`captured ${describe(e.target)}`)),
      on_("change", document, (e) => add(`change ${describe(e.target)}`)),
      on_("click", document, onTap),
      on_("popstate", window, () => add(`popstate ${location.pathname}`)),
      on_("pageshow", window, (e) => add(`pageshow persisted=${(e as PageTransitionEvent).persisted}`)),
      on_("pagehide", window, () => add("pagehide")),
      on_("beforeunload", window, () => add("beforeunload")),
      on_("visibilitychange", document, () => add(`visibility ${document.visibilityState}`)),
      on_("focus", window, () => add("focus")),
      on_("blur", window, () => add("blur")),
    ];
    if (navigation) {
      offs.push(
        on_(
          "navigate",
          navigation,
          (e) => {
            const n = e as NavEvent;
            add(`navigate ${n.navigationType} user=${n.userInitiated} ${n.destination?.url.replace(location.origin, "")}`);
          },
          false
        )
      );
    }

    return () => {
      history.pushState = push;
      history.replaceState = replace;
      offs.forEach((off) => off());
    };
  }, []);

  useEffect(() => {
    if (!on) return;
    let kept: string[] = [];
    try {
      kept = JSON.parse(sessionStorage.getItem(LOG) ?? "[]");
    } catch {}
    kept = [...kept, `${stamp()} PAGE ${pathname}`].slice(-MAX);
    try {
      sessionStorage.setItem(LOG, JSON.stringify(kept));
    } catch {}
    queueMicrotask(() => setLines(kept));
  }, [pathname, on]);

  if (!on) return null;
  return (
    <pre
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] m-0 max-h-[55vh] overflow-hidden whitespace-pre-wrap break-all bg-black/85 p-1.5 font-mono text-[9px] leading-[1.25] text-lime-300"
    >
      {lines.slice(-26).join("\n")}
    </pre>
  );
}
