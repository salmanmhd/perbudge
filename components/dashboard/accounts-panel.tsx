"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import {
  createAccount,
  updateAccount,
  archiveAccount,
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
        eyebrow="Accounts & cards"
        title={totalDue > 0 ? `${formatINR(totalDue)} on your cards this cycle` : "Your cards and accounts"}
        subtitle="Cards, banks, and wallets, with live credit-card dues."
      >
        <AddAccountButton onDone={() => router.refresh()} />
      </PageHeader>

      {cards.some((c) => c.creditLimit && (c.utilizationPct ?? 0) >= CARD_NEAR_PCT) && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-sm"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <p>
            <span className="font-semibold">Keep cards under {CARD_LIMIT_PCT}% of their limit.</span>{" "}
            <span className="text-muted-foreground">
              Using more than that can lower your credit score.{" "}
              {cards
                .filter((c) => c.creditLimit && (c.utilizationPct ?? 0) >= CARD_NEAR_PCT)
                .map((c) => `${c.name} is at ${c.utilizationPct}%`)
                .join(", ")}
              .
            </span>
          </p>
        </div>
      )}

      {totalLimit > 0 && (
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-3">
          <StatTile hero className="col-span-2 lg:col-span-1" icon={CreditCard} label="Due this cycle" value={formatINR(totalDue)} />
          <StatTile icon={Landmark} label="Total credit limit" value={formatINR(totalLimit)} />
          <StatTile icon={Wallet} label="Credit still free" value={formatINR(totalFree)} />
        </div>
      )}

      {/* Credit cards */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-medium">
            Credit Cards
          </h2>
          {totalDue > 0 && (
            <span className="text-xs text-muted-foreground">
              Total statement due{" "}
              <span className="font-mono font-semibold text-foreground">
                {formatINR(totalDue)}
              </span>
            </span>
          )}
        </div>

        {cards.length === 0 ? (
          <EmptyRow
            icon={CreditCard}
            text="No credit cards yet"
            hint="Add a card to track spending, utilization, and payment due dates."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {cards.map((c) => {
              const pct = c.utilizationPct ?? 0;
              const tone = utilizationTone(pct);
              const due = c.nextDueISO ? daysUntil(new Date(c.nextDueISO)) : null;
              return (
                <div
                  key={c._id}
                  className="group relative translucent-surface p-5"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                        <CreditCard className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="font-semibold leading-tight">{c.name}</p>
                        {c.last4 && (
                          <p className="text-xs text-muted-foreground font-mono">
                            •••• {c.last4}
                          </p>
                        )}
                      </div>
                    </div>
                    <AccountActions account={c} onDone={() => router.refresh()} />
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
                      <p className="font-mono text-2xl font-medium">{formatINR(c.cycleSpend || 0)}</p>
                      {c.creditLimit ? (
                        <p className="font-mono text-xs text-muted-foreground">
                          {formatINR(c.availableCredit ?? 0)} free of {formatINR(c.creditLimit)}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {c.creditLimit && pct >= CARD_NEAR_PCT ? (
                    <p
                      className={`mt-4 flex items-start gap-1.5 rounded-xl p-2.5 text-xs ${
                        pct >= CARD_LIMIT_PCT ? "bg-destructive/10 text-destructive" : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {pct >= CARD_LIMIT_PCT
                        ? `Over ${CARD_LIMIT_PCT}% of the limit. Spending more can lower your credit score.`
                        : `Near ${CARD_LIMIT_PCT}% of the limit. Going over can lower your credit score.`}
                    </p>
                  ) : null}

                  {c.emiMonthly ? (
                    <p className="mt-4 text-xs text-muted-foreground">
                      {c.emiCount} {c.emiCount === 1 ? "EMI" : "EMIs"} on this card ·{" "}
                      <span className="font-mono font-medium text-foreground">{formatINR(c.emiMonthly)}</span> / month
                      {c.emiOutstanding ? (
                        <>
                          {" "}· <span className="font-mono font-medium text-foreground">{formatINR(c.emiOutstanding)}</span>{" "}
                          still to pay, held against the limit
                        </>
                      ) : null}
                    </p>
                  ) : null}

                  {due !== null && (
                    <div className="mt-4 flex items-center gap-1.5 text-xs">
                      {due <= 5 ? (
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                      ) : null}
                      <span className="text-muted-foreground">
                        Payment due{" "}
                        {due === 0
                          ? "today"
                          : due < 0
                          ? `${Math.abs(due)}d overdue`
                          : `in ${due} day${due === 1 ? "" : "s"}`}
                      </span>
                    </div>
                  )}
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
