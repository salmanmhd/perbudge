"use client";

import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/**
 * "Install app" entry. Uses the browser's install prompt where available
 * (Chrome, Edge, Android); on iPhone/iPad shows the Share → Add to Home Screen
 * steps, since Safari has no prompt. Hidden once installed.
 */
export function InstallAppButton({ className = "", compact }: { className?: string; compact?: boolean }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [showIosHelp, setShowIosHelp] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferred(null);
    };
    // Read once from the browser; these never change during the session.
    queueMicrotask(() => {
      setInstalled(standalone);
      setIsIos(ios);
    });
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed || (!deferred && !isIos)) return null;

  const onClick = async () => {
    if (deferred) {
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      if (outcome === "accepted") setInstalled(true);
      setDeferred(null);
    } else {
      setShowIosHelp(true);
    }
  };

  return (
    <>
      <button type="button" onClick={onClick} className={className}>
        <Download className="h-5 w-5 shrink-0" />
        {!compact && <span>Install app</span>}
        {compact && <span className="text-[11px]">Install app</span>}
      </button>
      {showIosHelp && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-4 sm:items-center"
          onClick={() => setShowIosHelp(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-background p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Install Perbudge</h2>
              <button
                aria-label="Close"
                onClick={() => setShowIosHelp(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-3 space-y-2 text-sm">
              <li className="flex items-center gap-2">
                1. Tap <Share className="h-4 w-4 text-primary" /> <b>Share</b> in Safari&apos;s toolbar
              </li>
              <li>
                2. Choose <b>Add to Home Screen</b>
              </li>
              <li>
                3. Tap <b>Add</b>
              </li>
            </ol>
            <p className="mt-3 text-xs text-muted-foreground">
              This works in Safari. In other iPhone browsers, open this page in Safari first.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
