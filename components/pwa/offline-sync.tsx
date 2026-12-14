"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CloudOff } from "lucide-react";
import { saveOfflineEntries } from "@/app/actions/offline";
import { useCategories } from "@/components/categories/categories-provider";
import { categoriesForType } from "@/lib/categories";
import { dropEntries, readOutbox, saveDevice } from "@/lib/offline/outbox";

/**
 * Keeps the offline screen's category list current, and uploads anything it
 * collected as soon as the app is back.
 */
export function OfflineSync({ owner }: { owner: string }) {
  const router = useRouter();
  const categories = useCategories();
  const busy = useRef(false);
  const [message, setMessage] = useState<{ text: string; failed?: boolean } | null>(null);

  useEffect(() => {
    saveDevice({
      owner,
      categories: {
        expense: categoriesForType(categories, "expense").map((c) => c.label),
        income: categoriesForType(categories, "income").map((c) => c.label),
      },
    });
  }, [owner, categories]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const upload = async () => {
      const waiting = readOutbox().filter((e) => e.owner === owner);
      if (!waiting.length || busy.current || !navigator.onLine) return;
      busy.current = true;
      try {
        const { saved, rejected } = await saveOfflineEntries(waiting);
        dropEntries([...saved, ...rejected]);
        if (!saved.length && !rejected.length) return;
        setMessage(
          rejected.length
            ? { text: `${rejected.length} offline entries couldn't be saved. Please add them again.`, failed: true }
            : { text: `Uploaded ${saved.length} ${saved.length === 1 ? "entry" : "entries"} saved offline` }
        );
        clearTimeout(timer);
        timer = setTimeout(() => setMessage(null), 6000);
        router.refresh();
      } catch {
        // Still unreachable: they stay on the device for next time.
      } finally {
        busy.current = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") upload();
    };
    upload();
    // The server can come back while the phone never noticed it was away.
    const retry = setInterval(upload, 60_000);
    window.addEventListener("online", upload);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      clearInterval(retry);
      window.removeEventListener("online", upload);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [owner, router]);

  if (!message) return null;
  const Icon = message.failed ? CloudOff : Check;
  return (
    <p
      role="status"
      className="fixed top-3 left-1/2 z-[60] flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-full border border-border/60 bg-card px-4 py-2 text-xs font-medium shadow-md"
    >
      <Icon className={message.failed ? "h-4 w-4 shrink-0 text-destructive" : "h-4 w-4 shrink-0 text-primary"} />
      {message.text}
    </p>
  );
}
