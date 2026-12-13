import { formatINR } from "@/lib/finance";

export const AXIS_TICK = { fontSize: 11, fill: "var(--muted-foreground)" };

export const compactAmount = (v: number) =>
  v >= 100000 ? `${+(v / 100000).toFixed(1)}L` : v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(v);

/** The dark floating label every chart uses. */
export function TooltipBox({
  title,
  rows,
}: {
  title: React.ReactNode;
  rows: { label: string; value: number; color?: string }[];
}) {
  return (
    <div className="rounded-xl bg-[#0f1f1c] px-3 py-2 text-xs text-white shadow-xl ring-1 ring-white/15">
      <p className="mb-1 text-white/60">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center justify-between gap-5">
          <span className="flex items-center gap-1.5">
            {r.color && <span className="h-1.5 w-1.5 rounded-full" style={{ background: r.color }} />}
            {r.label}
          </span>
          <span className="font-mono font-semibold">{formatINR(r.value)}</span>
        </p>
      ))}
    </div>
  );
}
