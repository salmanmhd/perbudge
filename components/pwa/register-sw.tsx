"use client";

import { useEffect } from "react";

/** Registers the service worker (production only) so browsers offer "Install". */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .catch((e) => console.warn("Service worker registration failed:", e));
  }, []);
  return null;
}
