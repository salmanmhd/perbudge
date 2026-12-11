"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { updateBudgetPlan, type BudgetPlan, type ForecastDue } from "@/lib/actions/budget";
import { formatINR, sanitizeAmountInput } from "@/lib/finance";
import { CalendarRange, Loader2, Pencil, Plus, Trash2, ArrowRight } from "lucide-react";

/**
 * Month forecast: income minus everything already committed for this month
 * (planned outflows, EMIs, optionally dues), giving what's actually left.
 */
export function MonthForecast({ plan }: { plan: BudgetPlan }) {
  const router = useRouter();
  const f = plan.forecast;
  const [includePayable, setIncludePayable] = useState(f.includePayable);
  const [includeReceivable, setIncludeReceivable] = useState(f.includeReceivable);

  const income = plan.monthlyIncome;
  const plannedTotal = f.planned.reduce((s, p) => s + p.amount, 0);
  const payableTotal = f.payableDue.reduce((s, d) => s + d.amount, 0);
  const receivableTotal = f.receivableDue.reduce((s, d) => s + d.amount, 0);
  const left =
    income -
    plannedTotal -
    plan.monthlyEmiTotal -
    (includePayable ? payableTotal : 0) +
    (includeReceivable ? receivableTotal : 0);
  const positive = left >= 0;
  const monthName = new Date().toLocaleString("en-IN", { month: "long" });

  const toggle = async (key: "payable" | "receivable", value: boolean) => {
    if (key === "payable") setIncludePayable(value);
    else setIncludeReceivable(value);
    const res = await updateBudgetPlan(
      key === "payable" ? { forecastIncludePayable: value } : { forecastIncludeReceivable: value }
    );
    if (!res.success) {
      if (key === "payable") setIncludePayable(!value);
      else setIncludeReceivable(!value);
    }
  };

  return (
    <div className="rounded-2xl border border-border/60 p-5 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarRange className="h-4 w-4 text-primary" />
          <h2 className="font-semibold">{monthName} forecast</h2>
        </div>
        <PlannedEditor plan={plan} onDone={() => router.refresh()} />
      </div>

      <div>
        <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">
          Left after commitments
        </p>
        <p
          className={`text-3xl md:text-4xl font-bold font-mono tracking-tight ${
            positive ? "text-emerald-600 dark:text-emerald-500" : "text-destructive"
          }`}
        >
          {left < 0 ? "−" : ""}
          {formatINR(Math.abs(left))}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          {positive
            ? `Your savings goal is ${formatINR(plan.savingsTargetAmount)}; ${
                left >= plan.savingsTargetAmount
                  ? "this covers it."
                  : `you're ${formatINR(plan.savingsTargetAmount - left)} short of it.`
              }`
            : "Your planned outflows are more than your income this month."}
        </p>
      </div>

      <div className="space-y-1.5 text-sm">
        <Row label="Income" value={income} strong />
        {f.planned.length === 0 && (
          <p className="text-xs text-muted-foreground py-1">
            No planned outflows yet. Add rent, groceries, money sent home and so on with{" "}
            <span className="font-medium">Edit plan</span>.
          </p>
        )}
        {f.planned.map((p, i) => (
          <Row key={`${p.label}-${i}`} label={p.label} value={-p.amount} muted />
        ))}
        {plan.monthlyEmiTotal > 0 && (
          <Row label="Loans / EMIs" value={-plan.monthlyEmiTotal} muted href="/dashboard/loans" />
        )}

        <DueToggle
          label="Money I owe, due this month"
          checked={includePayable}
          onChange={(v) => toggle("payable", v)}
          total={payableTotal}
          dues={f.payableDue}
          sign={-1}
        />
        <DueToggle
          label="Money owed to me, due this month"
          checked={includeReceivable}
          onChange={(v) => toggle("receivable", v)}
          total={receivableTotal}
          dues={f.receivableDue}
          sign={1}
        />

        <div className="border-t border-border/50 my-1.5" />
        <Row label="Left this month" value={left} strong tone={positive ? "good" : "bad"} />
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  strong,
  muted,
  tone,
  href,
}: {
  label: string;
  value: number;
  strong?: boolean;
  muted?: boolean;
  tone?: "good" | "bad";
  href?: string;
}) {
  const toneClass =
    tone === "good" ? "text-emerald-600 dark:text-emerald-500" : tone === "bad" ? "text-destructive" : "";
  const inner = (
    <div className="flex items-center justify-between gap-3">
      <span
        className={`inline-flex items-center gap-1.5 ${muted ? "text-muted-foreground" : ""} ${
          strong ? "font-semibold" : ""
        }`}
      >
        {label}
        {href && <ArrowRight className="h-3 w-3 text-muted-foreground" />}
      </span>
      <span className={`font-mono ${strong ? "font-bold" : ""} ${toneClass}`}>
        {value < 0 ? "−" : value > 0 && !strong ? "+" : ""}
        {formatINR(Math.abs(value))}
      </span>
    </div>
  );
  return href ? (
    <Link href={href} className="block hover:opacity-80 transition-opacity">
      {inner}
    </Link>
  ) : (
    inner
  );
}

function DueToggle({
  label,
  checked,
  onChange,
  total,
  dues,
  sign,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  total: number;
  dues: ForecastDue[];
  sign: 1 | -1;
}) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return (
    <div className={checked ? "" : "opacity-60"}>
      <label className="flex items-center justify-between gap-3 cursor-pointer">
        <span className="inline-flex items-center gap-2 text-muted-foreground">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          {label}
        </span>
        <span className={`font-mono ${checked ? "" : "line-through"}`}>
          {total === 0 ? "" : sign < 0 ? "−" : "+"}
          {formatINR(total)}
        </span>
      </label>
      {dues.length > 0 && (
        <ul className="ml-6 mt-1 space-y-0.5 text-xs text-muted-foreground">
          {dues.map((d) => {
            const due = new Date(d.dueISO);
            const overdue = due < today;
            return (
              <li key={d.id} className="flex justify-between gap-3">
                <span>
                  {d.name} ·{" "}
                  <span className={overdue ? "text-destructive" : ""}>
                    {overdue ? "overdue since " : "due "}
                    {due.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                  </span>
                </span>
                <span className="font-mono">{formatINR(d.amount)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function PlannedEditor({ plan, onDone }: { plan: BudgetPlan; onDone: () => void }) {
  const [rows, setRows] = useState(
    plan.forecast.planned.length
      ? plan.forecast.planned.map((p) => ({ label: p.label, amount: String(p.amount) }))
      : [{ label: "", amount: "" }]
  );
  const [saving, setSaving] = useState(false);

  return (
    <ResponsiveModal
      title="Planned monthly outflows"
      description="Fixed amounts you set aside each month. EMIs come from the Loans page automatically."
      trigger={
        <Button variant="outline" size="sm" className="gap-1.5">
          <Pencil className="h-3.5 w-3.5" /> Edit plan
        </Button>
      }
    >
      {(close) => (
        <div className="space-y-4">
          <div className="space-y-2.5 max-h-[45vh] overflow-y-auto pr-1">
            {rows.map((r, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  value={r.label}
                  onChange={(e) =>
                    setRows((p) => p.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))
                  }
                  placeholder="Rent, Send home, Groceries…"
                  className="h-10 flex-1"
                />
                <div className="relative w-32">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                    ₹
                  </span>
                  <Input
                    inputMode="numeric"
                    value={r.amount}
                    onChange={(e) =>
                      setRows((p) =>
                        p.map((x, j) => (j === i ? { ...x, amount: sanitizeAmountInput(e.target.value) } : x))
                      )
                    }
                    placeholder="0"
                    className="h-10 pl-6 font-mono text-right"
                  />
                </div>
                <button
                  aria-label="Remove line"
                  onClick={() => setRows((p) => p.filter((_, j) => j !== i))}
                  className="p-2 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <Button
            variant="outline"
            className="w-full gap-1.5"
            onClick={() => setRows((p) => [...p, { label: "", amount: "" }])}
          >
            <Plus className="h-4 w-4" /> Add line
          </Button>
          <Button
            className="w-full h-12 rounded-xl text-base"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              const plannedExpenses = rows
                .filter((r) => r.label.trim() && Number(r.amount) > 0)
                .map((r) => ({ label: r.label.trim(), amount: Number(r.amount) }));
              const res = await updateBudgetPlan({ plannedExpenses });
              setSaving(false);
              if (res.success) {
                close();
                onDone();
              } else {
                alert(res.error);
              }
            }}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save plan"}
          </Button>
        </div>
      )}
    </ResponsiveModal>
  );
}
