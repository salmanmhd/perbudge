import { formatINR } from "@/lib/finance";
import type { FinancialPosition, VitalTone } from "@/lib/actions/insights";
import { ArrowDownLeft, ArrowUpRight, Scale } from "lucide-react";
import { Ring } from "@/components/charts/ring";

const TONE: Record<VitalTone, { text: string; dot: string }> = {
  good: { text: "text-emerald-600 dark:text-emerald-300", dot: "bg-emerald-500" },
  watch: { text: "text-amber-600 dark:text-amber-400", dot: "bg-amber-500" },
  urgent: { text: "text-destructive", dot: "bg-destructive" },
};

export function InsightsOverview({ position }: { position: FinancialPosition }) {
  const obligations = position.payable + position.loansOutstanding + position.cardDues;
  const owed = position.receivable;
  const dues = [
    { label: "Loans", value: position.loansOutstanding, color: "bg-chart-3" },
    { label: "Card dues", value: position.cardDues, color: "bg-chart-2" },
    { label: "You owe", value: position.payable, color: "bg-chart-4" },
  ].filter((d) => d.value > 0);
  const covered = obligations > 0 ? Math.round((owed / obligations) * 100) : 100;

  return (
    <div className="space-y-4">
      {/* ── Financial position ── */}
      <div className="translucent-surface p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-base font-medium">
              <Scale className="h-4 w-4 text-muted-foreground" /> Financial position
            </h2>
            <p className={`mt-3 font-mono text-4xl font-medium md:text-5xl ${position.netPosition >= 0 ? "" : "text-destructive"}`}>
              {formatINR(position.netPosition)}
            </p>
            <p className="mt-2 max-w-md text-xs text-muted-foreground">
              What you&apos;d have left after collecting what&apos;s owed to you and clearing every due.
              Savings and investments aren&apos;t counted.
            </p>
            <div className="mt-4 flex flex-wrap gap-x-8 gap-y-2">
              <div>
                <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <ArrowDownLeft className="h-3 w-3" /> Owed to you
                </p>
                <p className="font-mono text-lg font-medium">{formatINR(owed)}</p>
              </div>
              <div>
                <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <ArrowUpRight className="h-3 w-3" /> All dues
                </p>
                <p className="font-mono text-lg font-medium">{formatINR(obligations)}</p>
              </div>
            </div>
          </div>
          <Ring percent={covered} size={148} stroke={14}>
            <span className="font-mono text-2xl font-medium">{Math.min(covered, 999)}%</span>
            <span className="max-w-24 text-[10px] leading-tight text-muted-foreground">of dues covered</span>
          </Ring>
        </div>

        {/* What the dues are made of */}
        {dues.length > 0 && (
          <div className="mt-5 space-y-2">
            <div className="flex h-3 gap-1">
              {dues.map((d) => (
                <div key={d.label} className={`h-full min-w-2 rounded-full ${d.color}`} style={{ flexGrow: d.value }} />
              ))}
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
              {dues.map((d) => (
                <span key={d.label} className="inline-flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${d.color}`} /> {d.label}
                  <span className="font-mono text-foreground">{formatINR(d.value)}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── Vitals ── */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
        {position.vitals
          .filter((v) => !["savings", "emi", "cashflow"].includes(v.key))
          .map((v) => (
          <div key={v.key} className="translucent-surface p-4">
            <div className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${TONE[v.tone].dot}`} />
              <p className="text-xs text-muted-foreground">{v.label}</p>
            </div>
            <p className={`mt-1.5 font-mono text-2xl font-medium ${TONE[v.tone].text}`}>{v.display}</p>
            {v.sub && <p className="mt-0.5 text-[11px] text-muted-foreground">{v.sub}</p>}
          </div>
          ))}
      </div>
    </div>
  );
}
