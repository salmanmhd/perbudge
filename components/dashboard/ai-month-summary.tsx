"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { generateMyMonthlySummary } from "@/lib/actions/monthly-summary";
import { Loader2, Sparkles } from "lucide-react";

export function AiMonthSummary({
  month,
  monthLabel,
  initialText,
}: {
  month: string;
  monthLabel: string;
  initialText: string | null;
}) {
  const [text, setText] = useState(initialText);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="rounded-2xl border border-primary/20 bg-primary/5 p-5">
      <div className="flex items-center gap-2 text-primary">
        <Sparkles className="h-4 w-4" />
        <h2 className="font-semibold text-sm">AI recap · {monthLabel}</h2>
      </div>
      {text ? (
        <p className="mt-3 text-sm text-foreground/90 leading-relaxed whitespace-pre-line">{text}</p>
      ) : (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-muted-foreground">
            Recaps are written on the 1st of each month for the month before. This one isn&apos;t
            written yet.
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={async () => {
              setLoading(true);
              setError(null);
              const res = await generateMyMonthlySummary(month);
              setLoading(false);
              if (res.success) setText(res.text);
              else setError(res.error);
            }}
            className="gap-1.5"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Write it now
          </Button>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
      )}
    </div>
  );
}
