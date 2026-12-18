"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Link2, Pencil } from "lucide-react";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePicker } from "@/components/ui/date-picker";
import { FormSelect } from "@/components/ui/form-select";
import { useCategories } from "@/components/categories/categories-provider";
import { categoriesForType, findCategory } from "@/lib/categories";
import { updateTransaction } from "@/lib/actions/transaction-db";
import { getLinkOptions, linkTransaction, type LinkOptions } from "@/lib/actions/links";
import { useCreditCards, pickCard } from "@/hooks/use-credit-cards";

type TxType = "income" | "expense" | "transfer";
type PayMode = "cash" | "credit_card";

export interface EditableTransaction {
  _id: string;
  amount: number;
  category: string;
  type: TxType;
  paymentMode?: PayMode;
  /** Which card, for a credit-card entry. */
  accountId?: string;
  /** What this entry pays for, and its name. */
  link?: { kind: string; id: string };
  linkLabel?: string;
  note?: string;
  counterparty?: string;
  date: string;
  isRecurring: boolean;
}

/** Local yyyy-MM-dd for a date string. */
function toLocalISO(dateString: string) {
  const d = new Date(dateString);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function EditTransactionDialog({
  tx,
  compact,
}: {
  tx: EditableTransaction;
  /** Icon-only trigger (desktop table row). */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <ResponsiveModal
      open={open}
      onOpenChange={setOpen}
      title="Edit transaction"
      trigger={
        compact ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            aria-label="Edit transaction"
          >
            <Pencil className="h-4 w-4" />
          </Button>
        ) : (
          <Button variant="ghost" size="sm" className="h-8 text-muted-foreground gap-1">
            <Pencil className="h-3.5 w-3.5" />
            <span className="text-xs">Edit</span>
          </Button>
        )
      }
    >
      {/* Remount the form each time it opens so it starts from the saved values. */}
      {open && <EditForm tx={tx} onDone={() => setOpen(false)} />}
    </ResponsiveModal>
  );
}

function EditForm({ tx, onDone }: { tx: EditableTransaction; onDone: () => void }) {
  const router = useRouter();
  const allCategories = useCategories();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [type, setType] = useState<TxType>(tx.type);
  const [amount, setAmount] = useState(String(tx.amount));
  const [category, setCategory] = useState(
    findCategory(allCategories, tx.category)?.label ?? tx.category
  );
  const [note, setNote] = useState(tx.note ?? "");
  const [counterparty, setCounterparty] = useState(tx.counterparty ?? "");
  const [paymentMode, setPaymentMode] = useState<PayMode>(tx.paymentMode ?? "cash");
  const [date, setDate] = useState(toLocalISO(tx.date));
  const [isRecurring, setIsRecurring] = useState(tx.isRecurring);
  const [chosenCard, setChosenCard] = useState(tx.accountId ?? "");
  // What it pays for. Card payments and bills are made by their own buttons, so those stay as they are.
  const fixedLink = tx.link?.kind === "card_bill" || tx.link?.kind === "bill";
  const startLink = tx.link ? `${tx.link.kind}:${tx.link.id}` : "none";
  const [linkValue, setLinkValue] = useState(startLink);
  const [linkOptions, setLinkOptions] = useState<LinkOptions | null>(null);
  useEffect(() => {
    if (fixedLink || tx.type === "transfer") return;
    let live = true;
    getLinkOptions().then((o) => live && setLinkOptions(o));
    return () => {
      live = false;
    };
  }, [fixedLink, tx.type]);
  const linkChoices = useMemo(() => {
    const out: { value: string; label: string }[] = [{ value: "none", label: "Nothing" }];
    if (type === "expense") for (const l of linkOptions?.loans ?? []) out.push({ value: `loan:${l.id}`, label: `EMI · ${l.label}` });
    for (const o of linkOptions?.owed ?? []) {
      if ((o.direction === "receivable" && type === "income") || (o.direction === "payable" && type === "expense")) {
        out.push({ value: `owed:${o.id}`, label: `Settles · ${o.label}` });
      }
    }
    // Keep what it is linked to now selectable, even if that has since closed.
    if (startLink !== "none" && !out.some((c) => c.value === startLink)) out.push({ value: startLink, label: tx.linkLabel ?? "Linked" });
    return out;
  }, [linkOptions, type, startLink, tx.linkLabel]);
  const { cards, failed: cardsFailed, retry: retryCards } = useCreditCards(paymentMode === "credit_card");
  // Entries saved without a card were counted on the default one.
  const cardId = pickCard(cards, chosenCard);

  const options = useMemo(() => {
    const list = categoriesForType(allCategories, type === "income" ? "income" : "expense");
    // Keep the current value selectable even if it was deleted or is another type.
    return list.some((c) => c.label.toLowerCase() === category.toLowerCase())
      ? list
      : [{ id: "__current", label: category }, ...list];
  }, [allCategories, type, category]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter an amount greater than 0");
      return;
    }
    if (!note.trim()) {
      setError("Add a short description");
      return;
    }
    setError(null);

    // Keep the original time of day; only move the calendar date.
    let newDate: string | undefined;
    if (date !== toLocalISO(tx.date)) {
      const orig = new Date(tx.date);
      const [y, m, d] = date.split("-").map(Number);
      newDate = new Date(y, m - 1, d, orig.getHours(), orig.getMinutes()).toISOString();
    }

    startTransition(async () => {
      const res = await updateTransaction(tx._id, {
        type,
        amount: value,
        category,
        note: note.trim(),
        counterparty: counterparty.trim(),
        paymentMode,
        accountId: paymentMode === "credit_card" ? cardId || null : null,
        isRecurring,
        ...(newDate ? { date: newDate } : {}),
      });
      if (!res.success) {
        setError(res.error || "Couldn't save changes");
        return;
      }
      if (!fixedLink && linkValue !== startLink) {
        const [kind, id] = linkValue.split(":");
        const linked = await linkTransaction(tx._id, linkValue === "none" ? null : { kind: kind as "loan" | "owed", id });
        if (!linked.success) {
          setError(`Saved, but it couldn't be linked: ${linked.error}`);
          router.refresh();
          return;
        }
      }
      onDone();
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
        {(["expense", "income", "transfer"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setType(t)}
            className={`rounded-md py-1.5 text-sm capitalize transition-colors ${
              type === t ? "bg-background shadow-sm font-medium" : "text-muted-foreground"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="edit-amount">Amount (₹)</Label>
          <Input
            id="edit-amount"
            className="h-11"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-date">Date</Label>
          <DatePicker id="edit-date" value={date} onChange={setDate} disableFuture />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="edit-category">Category</Label>
        <FormSelect
          id="edit-category"
          value={category}
          onValueChange={setCategory}
          options={options.map((c) => ({ value: c.label, label: c.label }))}
          placeholder="Pick a category"
          className="h-11"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="edit-note">Description</Label>
        <Input
          id="edit-note"
            className="h-11"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What was it? e.g. Milk, Petrol, Rent"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="edit-counterparty">Paid to / from (optional)</Label>
          <Input
            id="edit-counterparty"
            className="h-11"
            value={counterparty}
            onChange={(e) => setCounterparty(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-mode">Paid with</Label>
          <FormSelect
            id="edit-mode"
            value={paymentMode}
            onValueChange={(v) => setPaymentMode(v as PayMode)}
            options={[
              { value: "cash", label: "Cash / UPI" },
              { value: "credit_card", label: "Credit card" },
            ]}
            className="h-11"
          />
        </div>
      </div>

      {paymentMode === "credit_card" && (
        <div className="space-y-1.5">
          <Label htmlFor="edit-card">Which card?</Label>
          {cards === null ? (
            cardsFailed ? (
              <button
                type="button"
                onClick={retryCards}
                className="w-full rounded-xl bg-destructive/10 py-2.5 text-sm text-destructive"
              >
                Couldn&apos;t load your cards. Tap to retry
              </button>
            ) : (
              <div className="h-11 animate-pulse rounded-xl bg-muted/60" />
            )
          ) : cards.length === 0 ? (
            <p className="rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">
              No cards yet. Add one under Accounts &amp; Cards.
            </p>
          ) : (
            <FormSelect
              id="edit-card"
              value={cardId}
              onValueChange={setChosenCard}
              options={cards.map((c) => ({ value: c._id, label: c.last4 ? `${c.name} ·${c.last4}` : c.name }))}
              className="h-11"
            />
          )}
        </div>
      )}

      {fixedLink ? (
        <p className="flex items-center gap-1.5 rounded-xl bg-primary/10 px-3 py-2 text-sm text-primary">
          <Link2 className="h-4 w-4" /> {tx.linkLabel ?? "Linked"}
        </p>
      ) : type !== "transfer" && linkChoices.length > 1 ? (
        <div className="space-y-1.5">
          <Label htmlFor="edit-link">Pays for</Label>
          <FormSelect id="edit-link" value={linkValue} onValueChange={setLinkValue} options={linkChoices} className="h-11" />
        </div>
      ) : null}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={isRecurring}
          onChange={(e) => setIsRecurring(e.target.checked)}
          className="h-4 w-4"
        />
        Recurring
      </label>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onDone} disabled={isPending}>
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
