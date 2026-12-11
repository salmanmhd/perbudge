"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateBudgetPlan, type BudgetPlan, type ForecastDue } from "@/lib/actions/budget";
import { formatINR, sanitizeAmountInput } from "@/lib/finance";
import {
  CalendarRange,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  ArrowRight,
  Telescope,
} from "lucide-react";

/* ── Forecast maths ───────────────────────────────────────────── */

interface Extra {
  label: string;
  amount: string;
  kind: "out" | "in";
}

function monthStart(offset: number) {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + offset, 1);
}

function monthName(offset: number) {
  return monthStart(offset).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

function computeForecast(
  plan: BudgetPlan,
  offset: number,
  includePayable: boolean,
  includeReceivable: boolean,
  extras: Extra[] = []
) {
  const f = plan.forecast;
  const start = monthStart(offset);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 0, 23, 59, 59, 999);
  // The current month also carries anything already overdue.
  const inMonth = (d: ForecastDue) => {
    const due = new Date(d.dueISO);
    return due <= end && (offset === 0 || due >= start);
  };
  const payable = f.dues.filter((d) => d.direction === "payable" && inMonth(d));
  const receivable = f.dues.filter((d) => d.direction === "receivable" && inMonth(d));
  const loans = f.loans.filter((l) => l.remainingEmis > offset);

  const plannedTotal = f.planned.reduce((s, p) => s + p.amount, 0);
  const emiTotal = loans.reduce((s, l) => s + l.emiAmount, 0);
  const payableTotal = payable.reduce((s, d) => s + d.amount, 0);
  const receivableTotal = receivable.reduce((s, d) => s + d.amount, 0);
  const extrasNet = extras.reduce(
    (s, e) => s + (Number(e.amount) || 0) * (e.kind === "in" ? 1 : -1),
    0
  );
  const left =
    plan.monthlyIncome -
    plannedTotal -
    emiTotal -
    (includePayable ? payableTotal : 0) +
    (includeReceivable ? receivableTotal : 0) +
    extrasNet;

  return { payable, receivable, loans, emiTotal, payableTotal, receivableTotal, left };
}

/* ── Card on the Budget page (current month) ──────────────────── */

export function MonthForecast({ plan }: { plan: BudgetPlan }) {
  const router = useRouter();
  const [includePayable, setIncludePayable] = useState(plan.forecast.includePayable);
  const [includeReceivable, setIncludeReceivable] = useState(plan.forecast.includeReceivable);

  const toggle = async (key: "payable" | "receivable", value: boolean) => {
    const set = key === "payable" ? setIncludePayable : setIncludeReceivable;
    set(value);
    const res = await updateBudgetPlan(
      key === "payable" ? { forecastIncludePayable: value } : { forecastIncludeReceivable: value }
    );
    if (!res.success) set(!value);
  };

  return (
    <div className="rounded-2xl border border-border/60 p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarRange className="h-4 w-4 text-primary" />
          <h2 className="font-semibold">{monthName(0).split(" ")[0]} forecast</h2>
        </div>
        <div className="flex gap-2">
          <ForecastExplorer
            plan={plan}
            includePayable={includePayable}
            includeReceivable={includeReceivable}
          />
          <PlannedEditor plan={plan} onDone={() => router.refresh()} />
        </div>
      </div>

      <ForecastBody
        plan={plan}
        offset={0}
        includePayable={includePayable}
        includeReceivable={includeReceivable}
        onTogglePayable={(v) => toggle("payable", v)}
        onToggleReceivable={(v) => toggle("receivable", v)}
      />
    </div>
  );
}

/* ── Modal: any month, with unsaved what-if lines ─────────────── */

const MONTHS_AHEAD = 12;
const extrasKey = (offset: number) => {
  const d = monthStart(offset);
  return `perbudge:forecast-extras:${d.getFullYear()}-${d.getMonth() + 1}`;
};

/** What-if lines live only in this browser, one list per month. */
function loadExtras(offset: number): Extra[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(extrasKey(offset));
    return raw ? (JSON.parse(raw) as Extra[]) : [];
  } catch {
    return [];
  }
}

function ForecastExplorer({
  plan,
  includePayable: savedPayable,
  includeReceivable: savedReceivable,
}: {
  plan: BudgetPlan;
  includePayable: boolean;
  includeReceivable: boolean;
}) {
  const [offset, setOffset] = useState(1);
  const [includePayable, setIncludePayable] = useState(savedPayable);
  const [includeReceivable, setIncludeReceivable] = useState(savedReceivable);
  const [extras, setExtras] = useState<Extra[]>(() => loadExtras(1));

  const chooseMonth = (next: number) => {
    setOffset(next);
    setExtras(loadExtras(next));
  };

  const saveExtras = (next: Extra[]) => {
    setExtras(next);
    try {
      if (next.length) localStorage.setItem(extrasKey(offset), JSON.stringify(next));
      else localStorage.removeItem(extrasKey(offset));
    } catch {
      /* storage unavailable: keep in memory only */
    }
  };

  return (
    <ResponsiveModal
      title="Forecast a month"
      description="Your planned lines and EMIs are included automatically. Extra lines you add here stay on this device only."
      trigger={
        <Button variant="outline" size="sm" className="gap-1.5">
          <Telescope className="h-3.5 w-3.5" /> Other months
        </Button>
      }
    >
      {() => (
        <div className="space-y-5">
          <div className="space-y-1.5">
            <label htmlFor="fc-month" className="text-sm font-medium">
              Month
            </label>
            <Select value={String(offset)} onValueChange={(v) => chooseMonth(Number(v))}>
              <SelectTrigger id="fc-month" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Array.from({ length: MONTHS_AHEAD + 1 }, (_, i) => (
                  <SelectItem key={i} value={String(i)}>
                    {monthName(i)}
                    {i === 0 ? " (this month)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <ForecastBody
            plan={plan}
            offset={offset}
            includePayable={includePayable}
            includeReceivable={includeReceivable}
            onTogglePayable={setIncludePayable}
            onToggleReceivable={setIncludeReceivable}
            extras={extras}
          />

          <div className="space-y-2.5">
            <p className="text-sm font-medium">What if… (not saved to your account)</p>
            {extras.map((x, i) => (
              <div key={i} className="flex items-center gap-2">
                <Select
                  value={x.kind}
                  onValueChange={(v) =>
                    saveExtras(extras.map((y, j) => (j === i ? { ...y, kind: v as Extra["kind"] } : y)))
                  }
                >
                  <SelectTrigger aria-label="In or out" className="w-[110px] shrink-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="out">− Spend</SelectItem>
                    <SelectItem value="in">+ Get</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  value={x.label}
                  onChange={(e) =>
                    saveExtras(extras.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))
                  }
                  placeholder="Trip, new phone, bonus…"
                  className="h-10 flex-1"
                />
                <Input
                  inputMode="numeric"
                  value={x.amount}
                  onChange={(e) =>
                    saveExtras(
                      extras.map((y, j) =>
                        j === i ? { ...y, amount: sanitizeAmountInput(e.target.value) } : y
                      )
                    )
                  }
                  placeholder="₹0"
                  className="h-10 w-28 font-mono text-right"
                />
                <button
                  aria-label="Remove line"
                  onClick={() => saveExtras(extras.filter((_, j) => j !== i))}
                  className="p-2 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            <Button
              variant="outline"
              className="w-full gap-1.5"
              onClick={() => saveExtras([...extras, { label: "", amount: "", kind: "out" }])}
            >
              <Plus className="h-4 w-4" /> Add a what-if line
            </Button>
          </div>
        </div>
      )}
    </ResponsiveModal>
  );
}

/* ── Shared breakdown ─────────────────────────────────────────── */

function ForecastBody({
  plan,
  offset,
  includePayable,
  includeReceivable,
  onTogglePayable,
  onToggleReceivable,
  extras = [],
}: {
  plan: BudgetPlan;
  offset: number;
  includePayable: boolean;
  includeReceivable: boolean;
  onTogglePayable: (v: boolean) => void;
  onToggleReceivable: (v: boolean) => void;
  extras?: Extra[];
}) {
  const fc = computeForecast(plan, offset, includePayable, includeReceivable, extras);
  const positive = fc.left >= 0;
  const when = offset === 0 ? "this month" : `in ${monthName(offset).split(" ")[0]}`;

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">
          Left after commitments
        </p>
        <p
          className={`text-3xl md:text-4xl font-bold font-mono tracking-tight ${
            positive ? "text-emerald-600 dark:text-emerald-500" : "text-destructive"
          }`}
        >
          {fc.left < 0 ? "−" : ""}
          {formatINR(Math.abs(fc.left))}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          {positive
            ? `Your savings goal is ${formatINR(plan.savingsTargetAmount)}; ${
                fc.left >= plan.savingsTargetAmount
                  ? "this covers it."
                  : `you're ${formatINR(plan.savingsTargetAmount - fc.left)} short of it.`
              }`
            : `Your outflows are more than your income ${when}.`}
        </p>
      </div>

      <div className="space-y-1.5 text-sm">
        <Row label="Income" value={plan.monthlyIncome} strong />
        {plan.forecast.planned.length === 0 && (
          <p className="text-xs text-muted-foreground py-1">
            No planned monthly expenses yet. Add rent, groceries, money sent home and so on with{" "}
            <span className="font-medium">Edit plan</span>.
          </p>
        )}
        {plan.forecast.planned.map((p, i) => (
          <Row key={`${p.label}-${i}`} label={p.label} value={-p.amount} muted />
        ))}
        {fc.loans.length > 0 && (
          <Row
            label={`Loans / EMIs (${fc.loans.length})`}
            value={-fc.emiTotal}
            muted
            href="/dashboard/loans"
          />
        )}
        {offset > 0 && plan.forecast.loans.length > fc.loans.length && (
          <p className="text-xs text-emerald-600 dark:text-emerald-500 ml-1">
            {plan.forecast.loans.length - fc.loans.length} loan(s) paid off by then
          </p>
        )}
        {extras
          .filter((e) => Number(e.amount) > 0)
          .map((e, i) => (
            <Row
              key={`x-${i}`}
              label={`${e.label || "What-if"} · not saved`}
              value={(Number(e.amount) || 0) * (e.kind === "in" ? 1 : -1)}
              muted
            />
          ))}

        <DueToggle
          label={`Money I owe, due ${when}`}
          checked={includePayable}
          onChange={onTogglePayable}
          total={fc.payableTotal}
          dues={fc.payable}
          sign={-1}
        />
        <DueToggle
          label={`Money owed to me, due ${when}`}
          checked={includeReceivable}
          onChange={onToggleReceivable}
          total={fc.receivableTotal}
          dues={fc.receivable}
          sign={1}
        />

        <div className="border-t border-border/50 my-1.5" />
        <Row label={`Left ${when}`} value={fc.left} strong tone={positive ? "good" : "bad"} />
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

/* ── Saved planned monthly expenses ───────────────────────────── */

function PlannedEditor({ plan, onDone }: { plan: BudgetPlan; onDone: () => void }) {
  const [rows, setRows] = useState(
    plan.forecast.planned.length
      ? plan.forecast.planned.map((p) => ({ label: p.label, amount: String(p.amount) }))
      : [{ label: "", amount: "" }]
  );
  const [saving, setSaving] = useState(false);

  return (
    <ResponsiveModal
      title="Monthly expenses"
      description="Fixed amounts you set aside every month. EMIs come from the Loans page automatically."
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
