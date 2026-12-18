"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { FormSelect } from "@/components/ui/form-select";
import { DatePicker } from "@/components/ui/date-picker";
import { getCreditCards, type CardOption } from "@/lib/actions/accounts";
import {
  createLoan,
  updateLoan,
  payEmi,
  getLoanPayments,
  deleteLoan,
  type LoanView,
} from "@/lib/actions/loans";
import { formatINR, daysUntil, sanitizeAmountInput, sanitizeIntInput, type LoanTrajectory } from "@/lib/finance";
import { LoanTrajectoryChart } from "@/components/dashboard/loan-trajectory";
import {
  Plus,
  Loader2,
  Trash2,
  Landmark,
  Check,
  CalendarClock,
  Pencil,
  CreditCard,
} from "lucide-react";

import { PageHeader } from "@/components/dashboard/page-header";
import { StatTile } from "@/components/dashboard/stat-tile";

export function LoansPanel({
  loans,
  monthlyTotal,
  trajectory,
}: {
  loans: LoanView[];
  monthlyTotal: number;
  trajectory: LoanTrajectory;
}) {
  const router = useRouter();
  const active = loans.filter((l) => l.status === "active");
  const closed = loans.filter((l) => l.status === "closed");
  const totalOutstanding = active.reduce((s, l) => s + l.outstanding, 0);

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Landmark}
        eyebrow="EMIs & loans"
        title={
          active.length === 0
            ? "No loans running"
            : trajectory.debtFreeLabel
              ? `You'll be debt-free by ${trajectory.debtFreeLabel}`
              : `${formatINR(totalOutstanding)} still to repay`
        }
        subtitle="Every obligation in one place, with progress and due dates."
      >
        <AddLoanButton onDone={() => router.refresh()} />
      </PageHeader>

      {active.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
          <StatTile hero icon={CalendarClock} label="Monthly EMIs"
          info={{ title: "Monthly EMIs", body: (<><p>The monthly amounts of your active loans, added up.</p><p>The budget reserves this once a month. An EMI you record is saved as an expense, but isn&apos;t counted again as everyday spending.</p></>) }} value={formatINR(monthlyTotal)} />
          <StatTile icon={Landmark} label="Still to repay"
          info={{ title: "Still to repay", body: <p>EMIs left times the monthly amount, for active loans. Interest is not recalculated, so it matches your schedule only if the EMI amount does.</p> }} value={formatINR(totalOutstanding)} />
          <StatTile className="col-span-2 md:col-span-1" icon={Check} label="Active loans" value={active.length} />
        </div>
      )}

      {/* Payoff trajectory — how the debt melts month by month */}
      {active.length > 0 && <LoanTrajectoryChart trajectory={trajectory} />}

      {loans.length === 0 ? (
        <div className="translucent-surface p-10 text-center">
          <Landmark className="h-9 w-9 mx-auto text-muted-foreground/40" />
          <p className="mt-3 font-medium">No loans or EMIs tracked</p>
          <p className="text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
            Add a home loan, car EMI, or gadget instalment to see payoff progress
            and never miss a due date.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {active.map((l) => (
            <LoanCard key={l._id} loan={l} onDone={() => router.refresh()} />
          ))}
        </div>
      )}


      {/* Completed loans — kept at the very bottom, faded */}
      {closed.length > 0 && (
        <div className="space-y-3">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Completed
          </p>
          {closed.map((l) => (
            <div key={l._id} className="opacity-50 hover:opacity-80 transition-opacity">
              <LoanCard loan={l} onDone={() => router.refresh()} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LoanCard({ loan, onDone }: { loan: LoanView; onDone: () => void }) {
  const due = daysUntil(new Date(loan.nextDueISO));
  const isClosed = loan.status === "closed";
  const left = loan.remainingEmis;
  // Month of the final EMI, counting from the next due date.
  const lastEmi = (() => {
    const d = new Date(loan.nextDueISO);
    return new Date(d.getFullYear(), d.getMonth() + Math.max(0, left - 1), 1).toLocaleDateString(
      "en-IN",
      { month: "short", year: "numeric" }
    );
  })();

  return (
    <div className="group translucent-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold truncate">{loan.name}</p>
            {!isClosed && (
              <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                {left} {left === 1 ? "EMI" : "EMIs"} left
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {loan.lender ? `${loan.lender} · ` : ""}
            {loan.emisPaid}/{loan.tenureMonths} paid
            {!isClosed && left > 0 && ` · last EMI ${lastEmi}`}
          </p>
          {loan.cardName && (
            <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              <CreditCard className="h-3 w-3" /> {loan.cardName}
            </p>
          )}
        </div>
        <div className="text-right shrink-0">
          <p className="text-lg font-bold font-mono leading-tight">
            {formatINR(loan.emiAmount)}
          </p>
          <p className="text-[11px] text-muted-foreground">/ month</p>
        </div>
      </div>

      {/* Progress */}
      <div className="mt-4 space-y-1.5">
        <div className="h-2.5 rounded-full bg-muted overflow-hidden">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${loan.progressPct}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">
            {loan.progressPct}% paid off
          </span>
          <span className="text-muted-foreground">
            {isClosed ? (
              "Fully paid"
            ) : (
              <>
                {formatINR(loan.outstanding)} left
              </>
            )}
          </span>
        </div>
      </div>

      <LoanHistory loan={loan} />

      {/* Footer actions */}
      <div className="mt-4 flex items-center justify-between gap-2">
        {isClosed ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-500 font-medium">
            <Check className="h-3.5 w-3.5" /> Closed
          </span>
        ) : (
          <span
            className={`inline-flex items-center gap-1.5 text-xs ${
              due <= 3 ? "text-amber-500 font-medium" : "text-muted-foreground"
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            {due === 0
              ? "Due today"
              : due < 0
              ? `${Math.abs(due)}d overdue`
              : `Due in ${due}d`}
          </span>
        )}

        <div className="flex items-center gap-1">
          {!isClosed && <PayEmiButton loan={loan} onDone={onDone} />}
          <EditLoanButton loan={loan} onDone={onDone} />
          <button
            aria-label="Delete loan"
            onClick={async () => {
              if (!confirm(`Delete "${loan.name}"?`)) return;
              await deleteLoan(loan._id);
              onDone();
            }}
            className="text-muted-foreground hover:text-destructive transition-colors p-1.5 rounded-lg hover:bg-muted"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Pay EMI: choose the amount and date, and it is saved as an expense linked to the loan. */
function PayEmiButton({ loan, onDone }: { loan: LoanView; onDone: () => void }) {
  return (
    <ResponsiveModal
      title={`Pay EMI · ${loan.name}`}
      description={loan.cardName ? `Charged to ${loan.cardName}` : undefined}
      trigger={
        <Button size="sm" variant="outline">
          <Check className="h-3.5 w-3.5" /> Pay EMI
        </Button>
      }
    >
      {(close) => <PayEmiForm loan={loan} close={close} onDone={onDone} />}
    </ResponsiveModal>
  );
}

function PayEmiForm({ loan, close, onDone }: { loan: LoanView; close: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(String(loan.emiAmount));
  const [date, setDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ text: string; again: boolean } | null>(null);

  const submit = async (force = false) => {
    setSaving(true);
    setError(null);
    const res = await payEmi(loan._id, { amount: Number(amount), date, force });
    if (res.success) {
      close();
      onDone();
      return;
    }
    setError({ text: res.error || "Couldn't record the payment.", again: res.code === "already" });
    setSaving(false);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="pay-amount">Amount</Label>
          <Input
            id="pay-amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(sanitizeAmountInput(e.target.value))}
            className="h-11 font-mono"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="pay-date">Date</Label>
          <DatePicker id="pay-date" value={date} onChange={setDate} disableFuture />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Saved as an expense linked to this loan. {loan.remainingEmis - 1 > 0 ? `${loan.remainingEmis - 1} left after this one.` : "This is the last one."}
      </p>
      {error && (
        <div className="space-y-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
          <p>{error.text}</p>
          {error.again && (
            <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => submit(true)}>
              Record another anyway
            </Button>
          )}
        </div>
      )}
      <Button className="w-full h-12 rounded-xl text-base" disabled={saving || !(Number(amount) > 0)} onClick={() => submit(false)}>
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Record payment"}
      </Button>
    </div>
  );
}

/** The dated payments recorded for a loan, loaded when opened. */
function LoanHistory({ loan }: { loan: LoanView }) {
  const [rows, setRows] = useState<{ id: string; date: string; amount: number; onCard: boolean }[] | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) getLoanPayments(loan._id).then(setRows);
        }}
        className="text-xs text-muted-foreground hover:text-foreground"
      >
        {open ? "Hide payments" : "Payments"}
      </button>
      {open && (
        <div className="mt-2 space-y-1 text-xs">
          {rows === null ? (
            <div className="h-5 w-32 animate-pulse rounded bg-muted/60" />
          ) : rows.length === 0 ? (
            <p className="text-muted-foreground">None recorded yet. Pay EMI saves one.</p>
          ) : (
            <>
              {rows.map((r) => (
                <div key={r.id} className="flex items-center justify-between">
                  <span className="text-muted-foreground">{r.date}</span>
                  <span className="font-mono font-medium">{formatINR(r.amount)}</span>
                </div>
              ))}
              <a href={`/dashboard/transactions?link=loan:${loan._id}`} className="inline-block text-primary hover:underline">
                See in transactions
              </a>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function AddLoanButton({ onDone }: { onDone: () => void }) {
  return (
    <ResponsiveModal
      title="Add loan / EMI"
      description="Home, car, gadget, or personal loan."
      trigger={
        <Button size="lg" className="h-10 rounded-full px-5 gap-2 shrink-0">
          <Plus className="h-4 w-4" /> Add
        </Button>
      }
    >
      {(close) => (
        <LoanForm
          submitLabel="Add loan"
          onSubmit={createLoan}
          onDone={() => {
            close();
            onDone();
          }}
        />
      )}
    </ResponsiveModal>
  );
}

function EditLoanButton({ loan, onDone }: { loan: LoanView; onDone: () => void }) {
  return (
    <ResponsiveModal
      title="Edit loan / EMI"
      description="Fix details or revise the EMI count."
      trigger={
        <button
          aria-label="Edit loan"
          className="text-muted-foreground hover:text-foreground transition-colors p-1.5 rounded-lg hover:bg-muted"
        >
          <Pencil className="h-4 w-4" />
        </button>
      }
    >
      {(close) => (
        <LoanForm
          loan={loan}
          submitLabel="Save changes"
          onSubmit={(data) => updateLoan(loan._id, data)}
          onDone={() => {
            close();
            onDone();
          }}
        />
      )}
    </ResponsiveModal>
  );
}

/** Shared add/edit form. Pre-fills from `loan` when editing. */
function LoanForm({
  loan,
  submitLabel,
  onSubmit,
  onDone,
}: {
  loan?: LoanView;
  submitLabel: string;
  onSubmit: (data: {
    name: string;
    lender?: string;
    principal: number;
    emiAmount: number;
    tenureMonths: number;
    emisPaid: number;
    dueDay: number;
    accountId: string | null;
  }) => Promise<{ success: boolean; error?: string }>;
  onDone: () => void;
}) {
  const [name, setName] = useState(loan?.name ?? "");
  const [lender, setLender] = useState(loan?.lender ?? "");
  const [principal, setPrincipal] = useState(loan ? String(loan.principal) : "");
  const [emiAmount, setEmiAmount] = useState(loan ? String(loan.emiAmount) : "");
  const [tenureMonths, setTenureMonths] = useState(loan ? String(loan.tenureMonths) : "");
  const [emisPaid, setEmisPaid] = useState(loan ? String(loan.emisPaid) : "");
  const [dueDay, setDueDay] = useState(loan ? String(loan.dueDay) : "");
  const [saving, setSaving] = useState(false);
  const [cards, setCards] = useState<CardOption[]>([]);
  // "none" rather than "", which a select option can't hold.
  const [cardId, setCardId] = useState(loan?.accountId ?? "none");

  useEffect(() => {
    let live = true;
    getCreditCards().then((list) => live && setCards(list));
    return () => {
      live = false;
    };
  }, []);

  const num = (s: string) => (s ? Number(s) : 0);
  const valid =
    name.trim() && num(emiAmount) > 0 && num(tenureMonths) > 0 && num(dueDay) >= 1;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2 col-span-2">
          <Label htmlFor="ln-name">Name</Label>
          <Input
            id="ln-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Car Loan"
            className="h-11"
          />
        </div>
        <div className="space-y-2 col-span-2">
          <Label htmlFor="ln-lender">Lender (optional)</Label>
          <Input
            id="ln-lender"
            value={lender}
            onChange={(e) => setLender(e.target.value)}
            placeholder="HDFC Bank"
            className="h-11"
          />
        </div>
        <NumField
          id="ln-emi"
          label="Monthly EMI"
          value={emiAmount}
          onChange={setEmiAmount}
          placeholder="15000"
          decimal
        />
        <NumField
          id="ln-due"
          label="Due day (1–31)"
          value={dueDay}
          onChange={(v) => setDueDay(sanitizeIntInput(v, 2))}
          placeholder="5"
        />
        <NumField
          id="ln-tenure"
          label="Total EMIs"
          value={tenureMonths}
          onChange={(v) => setTenureMonths(sanitizeIntInput(v))}
          placeholder="36"
        />
        <NumField
          id="ln-paid"
          label="EMIs paid"
          value={emisPaid}
          onChange={(v) => setEmisPaid(sanitizeIntInput(v))}
          placeholder="0"
        />
        {cards.length > 0 && (
          <div className="space-y-2 col-span-2">
            <Label htmlFor="ln-card">Charged to</Label>
            <FormSelect
              id="ln-card"
              value={cardId}
              onValueChange={setCardId}
              options={[
                { value: "none", label: "Not on a credit card (bank debit)" },
                ...cards.map((c) => ({ value: c._id, label: c.last4 ? `${c.name} ·${c.last4}` : c.name })),
              ]}
              className="h-11"
            />
          </div>
        )}
        <NumField
          id="ln-principal"
          label="Principal (optional)"
          value={principal}
          onChange={setPrincipal}
          placeholder="500000"
          decimal
          className="col-span-2"
        />
      </div>

      <Button
        className="w-full h-12 rounded-xl text-base"
        disabled={saving || !valid}
        onClick={async () => {
          setSaving(true);
          const res = await onSubmit({
            name: name.trim(),
            lender: lender.trim() || undefined,
            principal: num(principal) || num(emiAmount) * num(tenureMonths),
            emiAmount: num(emiAmount),
            tenureMonths: num(tenureMonths),
            emisPaid: num(emisPaid),
            dueDay: num(dueDay),
            accountId: cardId === "none" ? null : cardId,
          });
          if (res.success) {
            onDone();
          } else {
            alert(res.error);
            setSaving(false);
          }
        }}
      >
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : submitLabel}
      </Button>
    </div>
  );
}

function NumField({
  id,
  label,
  value,
  onChange,
  placeholder,
  className = "",
  decimal = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
  /** Allow up to 2 decimal places (money fields); otherwise digits only. */
  decimal?: boolean;
}) {
  return (
    <div className={`space-y-2 ${className}`}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode={decimal ? "decimal" : "numeric"}
        value={value}
        onChange={(e) =>
          onChange(
            decimal
              ? sanitizeAmountInput(e.target.value)
              : sanitizeIntInput(e.target.value)
          )
        }
        placeholder={placeholder}
        className="h-11 font-mono"
      />
    </div>
  );
}
