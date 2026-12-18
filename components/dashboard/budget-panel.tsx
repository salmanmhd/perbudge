"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { updateBudgetPlan, type BudgetPlan } from "@/lib/actions/budget";
import { categoriesForType } from "@/lib/categories";
import { useCategories } from "@/components/categories/categories-provider";
import { CategoryIcon } from "@/components/category-icon";
import { formatINR, sanitizeAmountInput } from "@/lib/finance";
import { BudgetCoach } from "@/components/dashboard/budget-coach";
import { MonthForecast } from "@/components/dashboard/month-forecast";
import {
  Loader2,
  Pencil,
  Target,
  PiggyBank,
  Sparkles,
  Gauge,
  ArrowRight,
} from "lucide-react";

import { PageHeader } from "@/components/dashboard/page-header";
import { Ring } from "@/components/charts/ring";
import { SectionTabs } from "@/components/dashboard/section-tabs";

const BUCKET_META = {
  needs: { label: "Needs", hint: "EMIs, rent, food, bills, transport", color: "text-chart-1" },
  wants: { label: "Wants", hint: "Shopping, entertainment, extras", color: "text-chart-2" },
  savings: { label: "Savings", hint: "What stays with you", color: "text-chart-3" },
} as const;

export function BudgetPanel({ plan }: { plan: BudgetPlan }) {
  const router = useRouter();
  const hasIncome = plan.monthlyIncome > 0;
  const savingsRate =
    hasIncome && plan.monthlyIncome > 0
      ? Math.round((plan.projectedSavings / plan.monthlyIncome) * 100)
      : 0;

  return (
    <div className="mx-auto w-full max-w-[880px] space-y-4">
      <PageHeader
        icon={PiggyBank}
        eyebrow="Budget"
        title={
          !hasIncome
            ? "Plan your month"
            : plan.safeToSpendLeft >= 0
              ? `${formatINR(Math.round(plan.safeToSpendLeft))} safe to spend this month`
              : `You're ${formatINR(Math.round(-plan.safeToSpendLeft))} over this month`
        }
        subtitle="Plan with the 50/30/20 rule and per-category limits, tracked live."
      >
        <EditPlanButton plan={plan} onDone={() => router.refresh()} />
      </PageHeader>

      {!hasIncome ? (
        <div className="translucent-surface p-10 text-center">
          <Target className="h-9 w-9 mx-auto text-muted-foreground/40" />
          <p className="mt-3 font-medium">Set your monthly income to start</p>
          <p className="text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
            Budgeting works off your take-home income. Add it and we&apos;ll build
            a 50/30/20 plan you can track against real spending.
          </p>
          <div className="mt-4 inline-block">
            <EditPlanButton plan={plan} onDone={() => router.refresh()} primary />
          </div>
        </div>
      ) : (
        <SectionTabs
          tabs={[
            {
              label: "This month",
              content: (
                <>
                  <MoneyFlow plan={plan} savingsRate={savingsRate} />
          {/* 50/30/20 */}
          <div className="translucent-surface p-5 space-y-5">
            <div className="flex items-center gap-2">
              <PiggyBank className="h-4 w-4 text-primary" />
              <h2 className="font-medium">The 50 / 30 / 20 split</h2>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {plan.buckets.map((b) => {
                const meta = BUCKET_META[b.bucket];
                const value = b.bucket === "savings" ? plan.projectedSavings : b.spent;
                const pct =
                  b.targetAmount > 0
                    ? Math.round((Math.max(0, value) / b.targetAmount) * 100)
                    : 0;
                const over = b.bucket !== "savings" && value > b.targetAmount;
                const under = b.bucket === "savings" && value < b.targetAmount;
                return (
                  <div key={b.bucket} className="flex min-w-0 flex-col items-center gap-2 text-center" title={meta.hint}>
                    <Ring percent={pct} size={92} stroke={10} color={over ? "text-destructive" : meta.color}>
                      <span className="font-mono text-lg font-medium">{pct}%</span>
                    </Ring>
                    <div>
                      <p className="text-sm font-medium">
                        {meta.label} <span className="text-xs text-muted-foreground">{b.targetPct}%</span>
                      </p>
                      <p className={`font-mono text-xs ${over || under ? "text-amber-600 dark:text-amber-400" : ""}`}>
                        {formatINR(Math.max(0, value))}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">of {formatINR(b.targetAmount)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Category budgets */}
          <div className="translucent-surface p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-primary" />
                <h2 className="font-semibold">Category limits</h2>
              </div>
              <CategoryBudgetsButton plan={plan} onDone={() => router.refresh()} />
            </div>

            {plan.categoryBudgets.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">
                No category limits set yet. Add limits to catch overspending early.
              </p>
            ) : (
              <div className="space-y-3">
                {plan.categoryBudgets.map((cb) => {
                  const pct =
                    cb.limit > 0 ? Math.round((cb.spent / cb.limit) * 100) : 0;
                  const over = cb.spent > cb.limit;
                  return (
                    <div key={cb.category} className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="capitalize flex items-center gap-2">
                          <CategoryIcon name={cb.category} colored className="h-4 w-4" />
                          {cb.category}
                        </span>
                        <span className="font-mono">
                          <span className={over ? "text-destructive font-semibold" : ""}>
                            {formatINR(cb.spent)}
                          </span>
                          <span className="text-muted-foreground">
                            {" "}
                            / {formatINR(cb.limit)}
                          </span>
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            over ? "bg-destructive" : "bg-chart-1"
                          }`}
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
                </>
              ),
            },
            {
              label: "Plan ahead",
              content: (
                <>
                  <MonthForecast plan={plan} />
          {/* Goals */}
          {plan.financialGoals && (
            <div className="translucent-surface p-5">
              <div className="flex items-center gap-2 text-primary">
                <Sparkles className="h-4 w-4" />
                <h2 className="font-semibold text-sm">Your goals</h2>
              </div>
              <p className="mt-2 text-sm text-foreground/90 leading-relaxed">
                {plan.financialGoals}
              </p>
            </div>
          )}
                </>
              ),
            },
            {
              label: "Coach",
              content: (
                <>
                  <PaceCard plan={plan} />
                  <BudgetCoach />
                </>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}

function MoneyFlow({ plan, savingsRate }: { plan: BudgetPlan; savingsRate: number }) {
  const disc = plan.discretionaryBudget;
  const spent = plan.totalSpent;
  const safe = plan.safeToSpendLeft;
  const daysLeft = Math.max(1, plan.daysInMonth - plan.daysElapsed + 1);
  const used = disc > 0 ? Math.round((spent / disc) * 100) : 100;

  return (
    <div className="translucent-surface p-5 md:p-6">
      <div className="flex flex-wrap items-center gap-6">
        <Ring percent={used} size={132} stroke={12} color={safe < 0 ? "text-destructive" : "text-chart-1"}>
          <span className="font-mono text-2xl font-medium">{Math.min(used, 999)}%</span>
          <span className="text-[10px] text-muted-foreground">used</span>
        </Ring>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">{safe >= 0 ? "You can spend about" : "Over your everyday budget by"}</p>
          <p className={`font-mono text-4xl font-medium ${safe < 0 ? "text-destructive" : ""}`}>
            {formatINR(Math.round(safe >= 0 ? safe / daysLeft : -safe))}
            {safe >= 0 && <span className="text-base text-muted-foreground"> a day</span>}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatINR(Math.round(spent))} spent of {formatINR(Math.round(disc))} · {daysLeft} days left
          </p>
        </div>
      </div>

      <details className="group mt-4 border-t border-border pt-3">
        <summary className="cursor-pointer list-none text-xs font-medium text-muted-foreground hover:text-foreground">
          <span className="group-open:hidden">How this is worked out</span>
          <span className="hidden group-open:inline">Hide the working</span>
        </summary>
        <div className="mt-3 space-y-1.5 text-sm">
          <FlowRow label="Income" value={plan.monthlyIncome} strong />
          <FlowRow label="Fixed EMIs" value={-plan.monthlyEmiTotal} muted hint="reserved once, even after you record it" href="/dashboard/loans" />
          <FlowRow label={`Savings goal (${plan.savingsTargetPct}%)`} value={-plan.savingsTargetAmount} muted />
          <div className="my-1.5 border-t border-border" />
          <FlowRow label="Everyday budget" value={disc} strong />
          <FlowRow label="Spent so far" value={-spent} muted hint="not EMI payments" href="/dashboard/transactions?type=expense" />
          <div className="my-1.5 border-t border-border" />
          <FlowRow label="Safe to spend" value={safe} strong tone={safe >= 0 ? "good" : "bad"} />
          <p className="pt-1 text-xs text-muted-foreground">Projected savings rate {savingsRate}%</p>
        </div>
      </details>
    </div>
  );
}

function FlowRow({
  label,
  value,
  strong,
  muted,
  tone,
  href,
  hint,
}: {
  label: string;
  value: number;
  strong?: boolean;
  muted?: boolean;
  tone?: "good" | "bad";
  href?: string;
  hint?: string;
}) {
  const toneClass =
    tone === "good"
      ? "text-emerald-600 dark:text-emerald-500"
      : tone === "bad"
      ? "text-destructive"
      : "";
  const inner = (
    <div className="flex items-center justify-between gap-3">
      <span
        className={`inline-flex items-center gap-1.5 ${muted ? "text-muted-foreground" : ""} ${
          strong ? "font-semibold" : ""
        }`}
      >
        {label}
        {hint && <span className="text-[11px] text-muted-foreground">· {hint}</span>}
        {href && <ArrowRight className="h-3 w-3 text-muted-foreground" />}
      </span>
      <span className={`font-mono ${strong ? "font-bold" : ""} ${toneClass}`}>
        {value < 0 ? "−" : ""}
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

function PaceCard({ plan }: { plan: BudgetPlan }) {
  const projected = plan.projectedMonthEndSpend;
  const projectedSavings = plan.monthlyIncome - projected;
  const overIncome = projected > plan.monthlyIncome;
  const belowTarget =
    plan.monthlyIncome > 0 &&
    projectedSavings < (plan.savingsTargetPct / 100) * plan.monthlyIncome;
  const tone = overIncome ? "bad" : belowTarget ? "warn" : "good";
  const toneRing =
    tone === "bad"
      ? "border-destructive/30 bg-destructive/5"
      : tone === "warn"
      ? "border-amber-500/30 bg-amber-500/5"
      : "border-emerald-500/30 bg-emerald-500/5";
  const toneText =
    tone === "bad"
      ? "text-destructive"
      : tone === "warn"
      ? "text-amber-600 dark:text-amber-500"
      : "text-emerald-600 dark:text-emerald-500";

  return (
    <div className={`rounded-3xl border p-5 ${toneRing}`}>
      <div className="flex items-center gap-2">
        <Gauge className={`h-4 w-4 ${toneText}`} />
        <h2 className="font-semibold text-sm">This month&apos;s pace</h2>
        <span className="ml-auto text-xs text-muted-foreground">
          Day {plan.daysElapsed} of {plan.daysInMonth}
        </span>
      </div>
      <p className="mt-3 text-sm text-foreground/90 leading-relaxed">
        You&apos;ve spent{" "}
        <span className="font-mono font-semibold">{formatINR(plan.totalSpent)}</span>{" "}
        so far. At this pace you&apos;ll finish the month at{" "}
        <span className={`font-mono font-semibold ${toneText}`}>
          {formatINR(projected)}
        </span>
        {plan.monthlyIncome > 0 && (
          <>
            {" "}
            — a projected{" "}
            <span className={`font-semibold ${projectedSavings >= 0 ? "" : "text-destructive"}`}>
              {projectedSavings >= 0 ? "saving" : "shortfall"} of{" "}
              {formatINR(Math.abs(projectedSavings))}
            </span>
            .
          </>
        )}
      </p>
    </div>
  );
}

function EditPlanButton({
  plan,
  onDone,
  primary,
}: {
  plan: BudgetPlan;
  onDone: () => void;
  primary?: boolean;
}) {
  const [monthlyIncome, setIncome] = useState(
    plan.monthlyIncome ? String(plan.monthlyIncome) : ""
  );
  const [savingsTargetPct, setSavings] = useState(String(plan.savingsTargetPct));
  const [financialGoals, setGoals] = useState(plan.financialGoals || "");
  const [saving, setSaving] = useState(false);

  return (
    <ResponsiveModal
      title="Edit budget plan"
      description="Income, savings target, and goals."
      trigger={
        primary ? (
          <Button size="lg" className="rounded-xl gap-2">
            <Target className="h-4 w-4" /> Set income
          </Button>
        ) : (
          <Button variant="outline" size="lg" className="rounded-xl gap-2 shrink-0">
            <Pencil className="h-4 w-4" /> Edit
          </Button>
        )
      }
    >
      {(close) => (
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="bp-income">Monthly take-home income</Label>
            <Input
              id="bp-income"
              inputMode="numeric"
              value={monthlyIncome}
              onChange={(e) => setIncome(sanitizeAmountInput(e.target.value))}
              placeholder="60000"
              className="h-11 font-mono"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bp-savings">Savings target (% of income)</Label>
            <Input
              id="bp-savings"
              inputMode="numeric"
              value={savingsTargetPct}
              onChange={(e) =>
                setSavings(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))
              }
              placeholder="20"
              className="h-11 font-mono"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bp-goals">Financial goals</Label>
            <textarea
              id="bp-goals"
              value={financialGoals}
              onChange={(e) => setGoals(e.target.value)}
              placeholder="Save ₹5L for an emergency fund, clear the car loan by 2027…"
              rows={3}
              className="w-full rounded-xl border border-input bg-transparent px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring resize-none"
            />
            <p className="text-xs text-muted-foreground">
              Perbudge&apos;s AI uses this to tailor advice to you.
            </p>
          </div>

          <Button
            className="w-full h-12 rounded-xl text-base"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              const res = await updateBudgetPlan({
                monthlyIncome: monthlyIncome ? Number(monthlyIncome) : 0,
                savingsTargetPct: savingsTargetPct ? Number(savingsTargetPct) : 20,
                financialGoals: financialGoals.trim(),
              });
              if (res.success) {
                close();
                onDone();
              } else {
                alert(res.error);
                setSaving(false);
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

function CategoryBudgetsButton({
  plan,
  onDone,
}: {
  plan: BudgetPlan;
  onDone: () => void;
}) {
  const initial: Record<string, string> = {};
  for (const cb of plan.categoryBudgets) initial[cb.category.toLowerCase()] = String(cb.limit);
  const [limits, setLimits] = useState<Record<string, string>>(initial);
  const [saving, setSaving] = useState(false);

  const allCategories = useCategories();
  const expenseCats = categoriesForType(allCategories, "expense").map((c) => ({
    ...c,
    // budgets are keyed by lowercase label (matches transaction.category)
    key: c.label.toLowerCase(),
  }));

  return (
    <ResponsiveModal
      title="Category limits"
      description="Set a monthly cap per category. Leave blank to skip."
      trigger={
        <Button variant="outline" size="sm" className="gap-1.5">
          <Pencil className="h-3.5 w-3.5" /> Edit limits
        </Button>
      }
    >
      {(close) => (
        <div className="space-y-4">
          <div className="space-y-2.5 max-h-[45vh] overflow-y-auto pr-1">
            {expenseCats.map((c) => (
              <div key={c.id} className="flex items-center gap-3">
                <span className="text-sm flex-1 capitalize flex items-center gap-2">
                  <CategoryIcon name={c.id} colored className="h-4 w-4" />
                  {c.label}
                </span>
                <div className="relative w-32">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                    ₹
                  </span>
                  <Input
                    inputMode="numeric"
                    value={limits[c.key] || ""}
                    onChange={(e) =>
                      setLimits((p) => ({
                        ...p,
                        [c.key]: sanitizeAmountInput(e.target.value),
                      }))
                    }
                    placeholder="0"
                    className="h-10 pl-6 font-mono text-right"
                  />
                </div>
              </div>
            ))}
          </div>

          <Button
            className="w-full h-12 rounded-xl text-base"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              const categoryBudgets = Object.entries(limits)
                .filter(([, v]) => v && Number(v) > 0)
                .map(([category, v]) => ({ category, limit: Number(v) }));
              const res = await updateBudgetPlan({ categoryBudgets });
              if (res.success) {
                close();
                onDone();
              } else {
                alert(res.error);
                setSaving(false);
              }
            }}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save limits"}
          </Button>
        </div>
      )}
    </ResponsiveModal>
  );
}
