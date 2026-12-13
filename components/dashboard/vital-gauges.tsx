import { Ring } from "@/components/charts/ring";
import type { Vital, VitalTone } from "@/lib/actions/insights";

const COLOR: Record<VitalTone, string> = { good: "text-chart-1", watch: "text-chart-2", urgent: "text-destructive" };
const WORD: Record<VitalTone, string> = { good: "Good", watch: "Watch", urgent: "Act now" };

/** The three numbers that decide whether a month is healthy. */
export function VitalGauges({ vitals }: { vitals: Vital[] }) {
  const main = ["savings", "emi", "cashflow"].flatMap((key) => vitals.find((v) => v.key === key) ?? []);
  return (
    <section className="translucent-surface grid grid-cols-3 gap-2 p-4 md:p-6">
      {main.map((v) => {
        const percent = v.display.endsWith("%") ? Math.abs(parseInt(v.display, 10)) : 100;
        return (
          <div key={v.key} className="flex min-w-0 flex-col items-center gap-2 text-center">
            <Ring percent={percent} size={96} stroke={9} color={COLOR[v.tone]}>
              <span className={`font-mono font-medium ${v.display.length > 6 ? "text-sm" : "text-xl"}`}>{v.display}</span>
            </Ring>
            <p className="text-sm font-medium">{v.label}</p>
            <p className={`text-[11px] ${COLOR[v.tone]}`}>{WORD[v.tone]}</p>
          </div>
        );
      })}
    </section>
  );
}
