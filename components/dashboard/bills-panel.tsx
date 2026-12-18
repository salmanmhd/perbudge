"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, Check, CreditCard, Loader2, Pencil, Plus, Receipt, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { FormSelect } from "@/components/ui/form-select";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatTile } from "@/components/dashboard/stat-tile";
import { createBill, deleteBill, markBillPaid, updateBill, type BillsData, type BillView, type UpcomingItem } from "@/lib/actions/bills";
import { formatINR, sanitizeAmountInput, sanitizeIntInput } from "@/lib/finance";
import { cn } from "@/lib/utils";

const money = (n: number) => formatINR(Math.round(n));

function dueText(days: number) {
  return days < 0 ? `${-days}d late` : days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days}d`;
}

const KIND_LABEL: Record<UpcomingItem["kind"], string> = { bill: "Bill", emi: "EMI", card: "Card", owed: "Due" };

export function BillsPanel({ bills, coming, categories, cards }: BillsData) {
  const router = useRouter();
  const refresh = () => router.refresh();
  const active = bills.filter((b) => b.active);
  const monthly = active.reduce((s, b) => s + b.amount, 0);
  const unpaid = active.filter((b) => b.status.state !== "paid");
  const unpaidTotal = unpaid.reduce((s, b) => s + b.amount, 0);
  const overdue = coming.filter((c) => c.days < 0).length;

  return (
    <div className="space-y-6">
      <PageHeader icon={Receipt} eyebrow="Bills" title={unpaidTotal > 0 ? `${money(unpaidTotal)} still to pay this month` : "All bills paid"}>
        <BillFormButton categories={categories} cards={cards} onDone={refresh} />
      </PageHeader>

      {bills.length > 0 && (
        <div className="grid grid-cols-3 gap-3 md:gap-4">
          <StatTile hero icon={Receipt} label="Monthly" value={money(monthly)} />
          <StatTile icon={CalendarClock} label="To pay" value={String(unpaid.length)} />
          <StatTile icon={Check} label="Late" value={String(overdue)} />
        </div>
      )}

      {/* Everything falling due: bills, EMIs, card bills and dues */}
      <section className="space-y-3">
        <h2 className="text-base font-medium">Coming up</h2>
        {coming.length === 0 ? (
          <p className="translucent-surface p-5 text-center text-sm text-muted-foreground">Nothing due in the next 2 weeks</p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden translucent-surface">
            {coming.map((c) => (
              <li key={`${c.kind}:${c.id}`}>
                <Link href={c.href} className="flex items-center gap-3 p-3.5 transition-colors hover:bg-muted/40">
                  <span className="w-14 shrink-0 rounded-full bg-muted px-2 py-0.5 text-center text-[11px] font-medium text-muted-foreground">{KIND_LABEL[c.kind]}</span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
                  <span className={cn("font-mono text-sm font-medium", c.direction === "receivable" && "text-emerald-600 dark:text-emerald-300")}>
                    {c.direction === "receivable" ? "+" : ""}
                    {money(c.amount)}
                  </span>
                  <span className={cn("w-16 shrink-0 text-right text-xs", c.days < 0 ? "font-semibold text-destructive" : c.days <= 3 ? "font-medium text-amber-500" : "text-muted-foreground")}>
                    {dueText(c.days)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-medium">Your bills</h2>
        {bills.length === 0 ? (
          <div className="translucent-surface p-8 text-center">
            <Receipt className="mx-auto h-8 w-8 text-muted-foreground/40" />
            <p className="mt-3 text-sm font-medium">No bills yet</p>
            <p className="mx-auto mt-1 max-w-xs text-xs text-muted-foreground">Add rent, subscriptions or fees to get a reminder before each is due.</p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {bills.map((b) => (
              <BillCard key={b.id} bill={b} categories={categories} cards={cards} onDone={refresh} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function BillCard({ bill, categories, cards, onDone }: { bill: BillView; categories: string[]; cards: BillsData["cards"]; onDone: () => void }) {
  const s = bill.status;
  const tone = s.state === "paid" ? "text-emerald-500" : s.state === "overdue" ? "text-destructive" : s.days <= 3 ? "text-amber-500" : "text-muted-foreground";
  return (
    <div className={cn("group translucent-surface p-4", !bill.active && "opacity-60")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold leading-tight">{bill.name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>{bill.category}</span>
            <span>Day {bill.dayOfMonth}</span>
            {bill.cardName && (
              <span className="inline-flex items-center gap-1">
                <CreditCard className="h-3 w-3" /> {bill.cardName}
              </span>
            )}
          </p>
        </div>
        <p className="font-mono text-lg font-medium">{money(bill.amount)}</p>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className={cn("text-xs font-medium", tone)}>
          {s.state === "paid" ? "Paid this month" : s.state === "overdue" ? `${-s.days}d late` : s.state === "due_today" ? "Due today" : `Due in ${s.days}d`}
        </span>
        <div className="flex items-center gap-1">
          {bill.active && s.state !== "paid" && <MarkPaidButton bill={bill} onDone={onDone} />}
          <BillFormButton bill={bill} categories={categories} cards={cards} onDone={onDone} />
          <button
            aria-label={`Delete ${bill.name}`}
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
            onClick={async () => {
              if (!confirm(`Delete "${bill.name}"? Payments already recorded are kept.`)) return;
              await deleteBill(bill.id);
              onDone();
            }}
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

function MarkPaidButton({ bill, onDone }: { bill: BillView; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const res = await markBillPaid(bill.id, { date: todayISO() });
        if (res.success) onDone();
        else alert(res.error);
        setBusy(false);
      }}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><Check className="h-3.5 w-3.5" /> Paid</>}
    </Button>
  );
}

function BillFormButton({ bill, categories, cards, onDone }: { bill?: BillView; categories: string[]; cards: BillsData["cards"]; onDone: () => void }) {
  return (
    <ResponsiveModal
      title={bill ? "Edit bill" : "Add a bill"}
      description={bill ? undefined : "Rent, a subscription, a SIP, school fees. Monthly."}
      trigger={
        bill ? (
          <button aria-label={`Edit ${bill.name}`} className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <Pencil className="h-4 w-4" />
          </button>
        ) : (
          <Button size="lg" className="h-10 shrink-0 gap-2 rounded-full px-5">
            <Plus className="h-4 w-4" /> Add
          </Button>
        )
      }
    >
      {(close) => <BillForm bill={bill} categories={categories} cards={cards} close={close} onDone={onDone} />}
    </ResponsiveModal>
  );
}

function BillForm({ bill, categories, cards, close, onDone }: { bill?: BillView; categories: string[]; cards: BillsData["cards"]; close: () => void; onDone: () => void }) {
  const [name, setName] = useState(bill?.name ?? "");
  const [amount, setAmount] = useState(bill ? String(bill.amount) : "");
  const [day, setDay] = useState(bill ? String(bill.dayOfMonth) : "");
  const [category, setCategory] = useState(bill?.category ?? (categories.find((c) => /bill/i.test(c)) ?? categories[0] ?? "Bills"));
  const [cardId, setCardId] = useState(bill?.accountId ?? "none");
  const [remind, setRemind] = useState(String(bill?.remindDaysBefore ?? 1));
  const [active, setActive] = useState(bill?.active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = name.trim() && Number(amount) > 0 && Number(day) >= 1 && Number(day) <= 31;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="bill-name">Name</Label>
        <Input id="bill-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Rent" className="h-11" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="bill-amt">Amount</Label>
          <Input id="bill-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(sanitizeAmountInput(e.target.value))} placeholder="15000" className="h-11 font-mono" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="bill-day">Due day (1–31)</Label>
          <Input id="bill-day" inputMode="numeric" value={day} onChange={(e) => setDay(sanitizeIntInput(e.target.value, 2))} placeholder="5" className="h-11 font-mono" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="bill-cat">Category</Label>
          <FormSelect id="bill-cat" value={category} onValueChange={setCategory} options={categories.map((c) => ({ value: c, label: c }))} className="h-11" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="bill-remind">Remind me</Label>
          <FormSelect
            id="bill-remind"
            value={remind}
            onValueChange={setRemind}
            options={[
              { value: "0", label: "On the day" },
              { value: "1", label: "1 day before" },
              { value: "2", label: "2 days before" },
              { value: "3", label: "3 days before" },
              { value: "7", label: "A week before" },
            ]}
            className="h-11"
          />
        </div>
        {cards.length > 0 && (
          <div className="col-span-2 space-y-2">
            <Label htmlFor="bill-card">Paid with</Label>
            <FormSelect
              id="bill-card"
              value={cardId}
              onValueChange={setCardId}
              options={[{ value: "none", label: "Cash / UPI / bank" }, ...cards.map((c) => ({ value: c._id, label: c.last4 ? `${c.name} ·${c.last4}` : c.name }))]}
              className="h-11"
            />
          </div>
        )}
      </div>
      {bill && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4" /> Active (untick to pause reminders)
        </label>
      )}
      {error && <p className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <Button
        className="h-12 w-full rounded-xl text-base"
        disabled={saving || !valid}
        onClick={async () => {
          setSaving(true);
          setError(null);
          const data = { name: name.trim(), amount: Number(amount), dayOfMonth: Number(day), category, accountId: cardId === "none" ? null : cardId, remindDaysBefore: Number(remind) };
          const res = bill ? await updateBill(bill.id, { ...data, active }) : await createBill(data);
          if (res.success) {
            close();
            onDone();
          } else {
            setError(res.error || "Couldn't save the bill.");
            setSaving(false);
          }
        }}
      >
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : bill ? "Save changes" : "Add bill"}
      </Button>
    </div>
  );
}
