"use client";

import { useEffect } from "react";

/** The deploy this copy of the app was built from. */
const MY_BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";

/**
 * An installed app is kept alive in the background for days, running the code
 * it first loaded. When it comes back to the front, check whether a newer
 * version has been deployed and, if so, load it. Never mid-edit: a sheet that
 * is open waits for the next time.
 */
export function UpdateOnResume() {
  useEffect(() => {
    if (MY_BUILD === "dev") return;
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState !== "visible" || !navigator.onLine) return;
      checking = true;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const { build } = (await res.json()) as { build?: string };
        if (build && build !== "dev" && build !== MY_BUILD && !document.querySelector('[role="dialog"]')) {
          window.location.reload();
        }
      } catch {
        // Offline or the server is down: keep what is running.
      } finally {
        checking = false;
      }
    };
    void check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);
  return null;
}
