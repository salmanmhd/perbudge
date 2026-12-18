"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { DatePicker } from "@/components/ui/date-picker";
import {
  createAccount,
  updateAccount,
  archiveAccount,
  payCardBill,
  type AccountView,
} from "@/lib/actions/accounts";
import type { AccountType } from "@/lib/models/account";
import { formatINR, daysUntil, sanitizeAmountInput } from "@/lib/finance";
import { CARD_LIMIT_PCT, CARD_NEAR_PCT } from "@/lib/card-limits";
import {
  Plus,
  CreditCard,
  Wallet,
  Landmark,
  Banknote,
  Loader2,
  Trash2,
  Pencil,
  AlertTriangle,
} from "lucide-react";

import { PageHeader } from "@/components/dashboard/page-header";
import { StatTile } from "@/components/dashboard/stat-tile";
import { Ring } from "@/components/charts/ring";

const ACCOUNT_TYPES: { value: AccountType; label: string; icon: typeof Wallet }[] = [
  { value: "cash", label: "Cash", icon: Banknote },
  { value: "bank", label: "Bank", icon: Landmark },
  { value: "credit_card", label: "Credit Card", icon: CreditCard },
  { value: "wallet", label: "Wallet", icon: Wallet },
];

/** Whole rupees: derived balances can carry stray paise (₹4,994.7). */
const money = (n: number) => formatINR(Math.round(n));
const compact = (n: number) => formatINR(Math.round(n), { compact: true });

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className={`font-mono text-sm font-medium ${warn ? "text-amber-500" : ""}`}>{value}</dd>
    </div>
  );
}

function utilizationTone(pct: number) {
  if (pct >= CARD_LIMIT_PCT) return { text: "text-destructive" };
  if (pct >= CARD_NEAR_PCT) return { text: "text-chart-2" };
  return { text: "text-chart-1" };
}

export function AccountsPanel({ accounts }: { accounts: AccountView[] }) {
  const router = useRouter();
  const cards = accounts.filter((a) => a.type === "credit_card");
  const others = accounts.filter((a) => a.type !== "credit_card");

  const totalDue = cards.reduce((s, c) => s + (c.cycleSpend || 0), 0);
  const totalLimit = cards.reduce((s, c) => s + (c.creditLimit || 0), 0);
  // After this cycle's spending and the balance on EMIs charged to a card.
  const totalFree = cards.reduce((s, c) => s + (c.availableCredit ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={CreditCard}
        eyebrow="Cards & accounts"
        title={totalDue > 0 ? `${money(totalDue)} on cards this cycle` : "Cards & accounts"}
      >
        <AddAccountButton onDone={() => router.refresh()} />
      </PageHeader>

      {totalLimit > 0 && (
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-3">
          <StatTile
            hero
            className="col-span-2 lg:col-span-1"
            icon={CreditCard}
            label="This cycle"
            info={{
              title: "This cycle",
              body: (
                <>
                  <p>Spent on each credit card since its statement date, added up. Cards with no statement day use the 1st of the month.</p>
                  <p>Bill payments you record lower what a card owes (shown on the card) but are not subtracted from this figure.</p>
                </>
              ),
            }}
            value={money(totalDue)}
          />
          <StatTile icon={Landmark} label="Limit" info={{ title: "Limit", body: <p>The credit limits you entered, added up. A card with no limit isn&apos;t included.</p> }} value={compact(totalLimit)} />
          <StatTile
            icon={Wallet}
            label="Free"
            info={{
              title: "Free",
              body: (
                <>
                  <p>Limit, minus what each card still owes from this cycle, minus the balance still to pay on EMIs charged to it.</p>
                  <p>It is an estimate from what you recorded. It won&apos;t match the bank until every card payment and charge is entered.</p>
                </>
              ),
            }}
            value={compact(totalFree)}
          />
        </div>
      )}

      {/* Credit cards */}
      <section className="space-y-4">
        <h2 className="text-base font-medium">Credit cards</h2>

        {cards.length === 0 ? (
          <EmptyRow
            icon={CreditCard}
            text="No credit cards yet"
            hint="Add one to track spend, limit and due dates."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {cards.map((c) => {
              const pct = c.utilizationPct ?? 0;
              const tone = utilizationTone(pct);
              const due = c.nextDueISO ? daysUntil(new Date(c.nextDueISO)) : null;
              const flag = !c.creditLimit ? null : pct >= CARD_LIMIT_PCT ? "over" : pct >= CARD_NEAR_PCT ? "near" : null;
              return (
                <div key={c._id} className="group relative translucent-surface p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                        <CreditCard className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-semibold leading-tight">{c.name}</p>
                        {c.last4 && <p className="font-mono text-xs text-muted-foreground">•••• {c.last4}</p>}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      {flag && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            flag === "over" ? "bg-destructive/15 text-destructive" : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          <AlertTriangle className="h-3 w-3" />
                          {flag === "over" ? "Over" : "Near"} {CARD_LIMIT_PCT}%
                        </span>
                      )}
                      <AccountActions account={c} onDone={() => router.refresh()} />
                    </div>
                  </div>

                  <div className="mt-5 flex items-center gap-4">
                    {c.creditLimit ? (
                      <Ring percent={pct} size={84} stroke={9} color={tone.text}>
                        <span className="font-mono text-base font-medium">{pct}%</span>
                        <span className="text-[10px] text-muted-foreground">used</span>
                      </Ring>
                    ) : null}
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">This cycle</p>
                      {c.cycleStartKey ? (
                        <Link
                          href={`/dashboard/transactions?account=${c._id}&from=${c.cycleStartKey}&to=${todayISO()}`}
                          className="font-mono text-2xl font-medium underline-offset-4 hover:underline"
                          aria-label={`${c.name}: see this cycle's records`}
                        >
                          {money(c.cycleSpend || 0)}
                        </Link>
                      ) : (
                        <p className="font-mono text-2xl font-medium">{money(c.cycleSpend || 0)}</p>
                      )}
                      {(c.paidThisCycle ?? 0) > 0 && (
                        <p className="font-mono text-xs text-muted-foreground">
                          Paid {money(c.paidThisCycle ?? 0)} · {money(c.dueNow ?? 0)} to pay
                        </p>
                      )}
                    </div>
                  </div>

                  <dl className="mt-5 grid grid-cols-3 gap-2 border-t border-border/50 pt-4">
                    <Stat label="Free" value={c.creditLimit ? compact(c.availableCredit ?? 0) : "–"} />
                    <Stat label="Limit" value={c.creditLimit ? compact(c.creditLimit) : "–"} />
                    <Stat
                      label="Due"
                      value={due === null ? "–" : due < 0 ? `${-due}d late` : due === 0 ? "Today" : `${due}d`}
                      warn={due !== null && due <= 5}
                    />
                  </dl>

                  {(c.dueNow ?? 0) > 0 && <PayBillButton card={c} onDone={() => router.refresh()} />}

                  {c.emiCount ? (
                    <div className="mt-3 flex items-center gap-3 rounded-xl bg-muted/50 px-3 py-2 text-xs">
                      <span className="text-muted-foreground">EMI ×{c.emiCount}</span>
                      <span className="font-mono font-medium">
                        {money(c.emiMonthly ?? 0)}
                        <span className="font-sans text-muted-foreground">/mo</span>
                      </span>
                      <span className="ml-auto font-mono font-medium">
                        {money(c.emiOutstanding ?? 0)} <span className="font-sans text-muted-foreground">left</span>
                      </span>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Other accounts */}
      <section className="space-y-4">
        <h2 className="text-base font-medium">
          Cash · Bank · Wallet
        </h2>
        {others.length === 0 ? (
          <EmptyRow
            icon={Wallet}
            text="No other accounts"
            hint="Optional — add bank or wallet accounts to organise where money sits."
          />
        ) : (
          <div className="divide-y divide-border overflow-hidden translucent-surface">
            {others.map((a) => {
              const Icon =
                ACCOUNT_TYPES.find((t) => t.value === a.type)?.icon || Wallet;
              return (
                <div
                  key={a._id}
                  className="group flex items-center gap-3 p-4 hover:bg-muted/40 transition-colors"
                >
                  <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center shrink-0">
                    <Icon className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{a.name}</p>
                    <p className="text-xs text-muted-foreground capitalize">
                      {a.type}
                      {a.isDefault ? " · default" : ""}
                    </p>
                  </div>
                  <AccountActions account={a} onDone={() => router.refresh()} />
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function EmptyRow({
  icon: Icon,
  text,
  hint,
}: {
  icon: typeof Wallet;
  text: string;
  hint: string;
}) {
  return (
    <div className="translucent-surface p-8 text-center">
      <Icon className="h-8 w-8 mx-auto text-muted-foreground/40" />
      <p className="mt-3 text-sm font-medium">{text}</p>
      <p className="text-xs text-muted-foreground mt-1 max-w-xs mx-auto">{hint}</p>
    </div>
  );
}

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Record paying a card's bill. A transfer, so it is not counted as spending a second time. */
function PayBillButton({ card, onDone }: { card: AccountView; onDone: () => void }) {
  return (
    <ResponsiveModal
      title={`Pay ${card.name} bill`}
      trigger={
        <Button type="button" size="sm" variant="outline" className="mt-3 w-full">
          Pay bill
        </Button>
      }
    >
      {(close) => <PayBillForm card={card} close={close} onDone={onDone} />}
    </ResponsiveModal>
  );
}

function PayBillForm({ card, close, onDone }: { card: AccountView; close: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(String(Math.round(card.dueNow ?? 0)));
  const [date, setDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="bill-amount">Amount</Label>
          <Input
            id="bill-amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(sanitizeAmountInput(e.target.value))}
            className="h-11 font-mono"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="bill-date">Date</Label>
          <DatePicker id="bill-date" value={date} onChange={setDate} disableFuture />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {money(card.dueNow ?? 0)} to pay this cycle. This lowers what the card owes and isn&apos;t counted as spending.
      </p>
      {error && <p className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <Button
        className="w-full h-12 rounded-xl text-base"
        disabled={saving || !(Number(amount) > 0)}
        onClick={async () => {
          setSaving(true);
          setError(null);
          const res = await payCardBill(card._id, { amount: Number(amount), date });
          if (res.success) {
            close();
            onDone();
          } else {
            setError(res.error || "Couldn't record the payment.");
            setSaving(false);
          }
        }}
      >
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Record payment"}
      </Button>
    </div>
  );
}

function AccountActions({ account, onDone }: { account: AccountView; onDone: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <EditAccountButton account={account} onDone={onDone} />
      <DeleteAccountButton id={account._id} onDone={onDone} />
    </div>
  );
}

function EditAccountButton({ account, onDone }: { account: AccountView; onDone: () => void }) {
  return (
    <ResponsiveModal
      title={account.type === "credit_card" ? "Edit card" : "Edit account"}
      description={account.name}
      trigger={
        <button
          type="button"
          aria-label={`Edit ${account.name}`}
          className="p-2 -m-2 text-muted-foreground hover:text-foreground transition-all md:opacity-0 md:group-hover:opacity-100 focus:opacity-100"
        >
          <Pencil className="h-4 w-4" />
        </button>
      }
    >
      {(close) => <EditAccountForm account={account} close={close} onDone={onDone} />}
    </ResponsiveModal>
  );
}

function EditAccountForm({
  account,
  close,
  onDone,
}: {
  account: AccountView;
  close: () => void;
  onDone: () => void;
}) {
  const isCard = account.type === "credit_card";
  const [name, setName] = useState(account.name);
  const [creditLimit, setCreditLimit] = useState(account.creditLimit ? String(account.creditLimit) : "");
  const [last4, setLast4] = useState(account.last4 ?? "");
  const [billingCycleDay, setBillingCycleDay] = useState(
    account.billingCycleDay ? String(account.billingCycleDay) : ""
  );
  const [dueDay, setDueDay] = useState(account.dueDay ? String(account.dueDay) : "");
  const [isDefault, setIsDefault] = useState(account.isDefault);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        setError(null);
        const res = await updateAccount(account._id, {
          name,
          isDefault,
          ...(isCard
            ? {
                creditLimit: creditLimit ? Number(creditLimit) : null,
                last4: last4 || null,
                billingCycleDay: billingCycleDay ? Number(billingCycleDay) : null,
                dueDay: dueDay ? Number(dueDay) : null,
              }
            : {}),
        });
        if (res.success) {
          close();
          onDone();
        } else {
          setError(res.error || "Couldn't save changes");
          setSaving(false);
        }
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="edit-acc-name">Name</Label>
        <Input id="edit-acc-name" value={name} onChange={(e) => setName(e.target.value)} className="h-11" />
      </div>

      {isCard && (
        <div className="space-y-4 rounded-2xl bg-muted/40 p-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="edit-cc-limit">Credit limit</Label>
              <Input
                id="edit-cc-limit"
                inputMode="numeric"
                value={creditLimit}
                onChange={(e) => setCreditLimit(sanitizeAmountInput(e.target.value))}
                placeholder="200000"
                className="h-11 font-mono"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-cc-last4">Last 4</Label>
              <Input
                id="edit-cc-last4"
                inputMode="numeric"
                maxLength={4}
                value={last4}
                onChange={(e) => setLast4(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="4242"
                className="h-11 font-mono"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-cc-bill">Statement day</Label>
              <Input
                id="edit-cc-bill"
                inputMode="numeric"
                value={billingCycleDay}
                onChange={(e) => setBillingCycleDay(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
                placeholder="1–31"
                className="h-11 font-mono"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-cc-due">Due day</Label>
              <Input
                id="edit-cc-due"
                inputMode="numeric"
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
                placeholder="1–31"
                className="h-11 font-mono"
              />
            </div>
          </div>
        </div>
      )}

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={isDefault}
          onChange={(e) => setIsDefault(e.target.checked)}
          className="mt-0.5 h-4 w-4"
        />
        <span>
          {isCard ? "Default card" : "Default account"}
          {isCard && (
            <span className="block text-xs text-muted-foreground">
              Credit-card spending with no card chosen is counted here.
            </span>
          )}
        </span>
      </label>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <Button type="submit" className="w-full h-12 rounded-xl text-base" disabled={saving || !name.trim()}>
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save changes"}
      </Button>
    </form>
  );
}

function DeleteAccountButton({ id, onDone }: { id: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      aria-label="Remove account"
      disabled={busy}
      onClick={async () => {
        if (!confirm("Remove this account? Its transactions are kept.")) return;
        setBusy(true);
        await archiveAccount(id);
        onDone();
      }}
      className="p-2 -m-2 text-muted-foreground hover:text-destructive transition-all md:opacity-0 md:group-hover:opacity-100 focus:opacity-100"
    >
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Trash2 className="h-4 w-4" />
      )}
    </button>
  );
}

function AddAccountButton({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("credit_card");
  const [creditLimit, setCreditLimit] = useState("");
  const [billingCycleDay, setBillingCycleDay] = useState("");
  const [dueDay, setDueDay] = useState("");
  const [last4, setLast4] = useState("");
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setName("");
    setType("credit_card");
    setCreditLimit("");
    setBillingCycleDay("");
    setDueDay("");
    setLast4("");
    setSaving(false);
  };

  return (
    <ResponsiveModal
      title="Add account"
      description="Track a card, bank, or wallet."
      trigger={
        <Button size="lg" className="h-10 rounded-full px-5 gap-2 shrink-0">
          <Plus className="h-4 w-4" /> Add
        </Button>
      }
    >
      {(close) => (
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Type</Label>
            <div className="grid grid-cols-2 gap-2">
              {ACCOUNT_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setType(t.value)}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-medium transition-all ${
                    type === t.value
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border/50 text-muted-foreground hover:bg-muted/50"
                  }`}
                >
                  <t.icon className="h-4 w-4" /> {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="acc-name">Name</Label>
            <Input
              id="acc-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={type === "credit_card" ? "HDFC Millennia" : "SBI Savings"}
              className="h-11"
            />
          </div>

          {type === "credit_card" && (
            <div className="space-y-4 rounded-2xl bg-muted/40 p-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="cc-limit">Credit limit</Label>
                  <Input
                    id="cc-limit"
                    inputMode="numeric"
                    value={creditLimit}
                    onChange={(e) =>
                      setCreditLimit(sanitizeAmountInput(e.target.value))
                    }
                    placeholder="200000"
                    className="h-11 font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cc-last4">Last 4</Label>
                  <Input
                    id="cc-last4"
                    inputMode="numeric"
                    maxLength={4}
                    value={last4}
                    onChange={(e) => setLast4(e.target.value.replace(/[^0-9]/g, ""))}
                    placeholder="4242"
                    className="h-11 font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cc-bill">Statement day</Label>
                  <Input
                    id="cc-bill"
                    inputMode="numeric"
                    value={billingCycleDay}
                    onChange={(e) =>
                      setBillingCycleDay(
                        e.target.value.replace(/[^0-9]/g, "").slice(0, 2)
                      )
                    }
                    placeholder="1–31"
                    className="h-11 font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cc-due">Due day</Label>
                  <Input
                    id="cc-due"
                    inputMode="numeric"
                    value={dueDay}
                    onChange={(e) =>
                      setDueDay(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))
                    }
                    placeholder="1–31"
                    className="h-11 font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          <Button
            className="w-full h-12 rounded-xl text-base"
            disabled={saving || !name.trim()}
            onClick={async () => {
              setSaving(true);
              const res = await createAccount({
                name: name.trim(),
                type,
                creditLimit: creditLimit ? Number(creditLimit) : undefined,
                billingCycleDay: billingCycleDay ? Number(billingCycleDay) : undefined,
                dueDay: dueDay ? Number(dueDay) : undefined,
                last4: last4 || undefined,
              });
              if (res.success) {
                reset();
                close();
                onDone();
              } else {
                alert(res.error);
                setSaving(false);
              }
            }}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add account"}
          </Button>
        </div>
      )}
    </ResponsiveModal>
  );
}
