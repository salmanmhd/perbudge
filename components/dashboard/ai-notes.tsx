"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, Lightbulb, ListChecks, NotebookText, X } from "lucide-react";
import { dismissAiNote, type NoteView } from "@/lib/actions/ai-notes";
import { Explain } from "@/components/dashboard/explain";

const KIND = {
  insight: { label: "Insight", icon: Lightbulb },
  suggestion: { label: "Suggestion", icon: ListChecks },
  summary: { label: "Summary", icon: NotebookText },
} as const;

/** Notes written by a connected AI app. Plain text; each can be put away. */
export function AiNotes({ notes }: { notes: NoteView[] }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  const shown = notes.filter((n) => !hidden.includes(n.id));
  if (!shown.length) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="flex items-center gap-2 text-base font-medium">
          <Bot className="h-4 w-4 text-primary" /> From your AI
        </h2>
        <Explain title="From your AI">
          <p>Notes an AI app you connected to Perbudge saved here after looking at your records. They are written by the AI, not calculated by Perbudge, so check anything important against your figures.</p>
          <p>Dismiss a note to put it away.</p>
        </Explain>
      </div>
      <ul className="space-y-3">
        {shown.map((n) => {
          const k = KIND[n.kind] ?? KIND.insight;
          return (
            <li key={n.id} className="translucent-surface p-4">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <k.icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold leading-snug">{n.title}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {k.label}
                    {n.period ? ` · ${n.period}` : ""} · {new Date(n.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{n.body}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Dismiss ${n.title}`}
                  className="-m-1 rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  onClick={async () => {
                    setHidden((h) => [...h, n.id]);
                    await dismissAiNote(n.id);
                    router.refresh();
                  }}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
