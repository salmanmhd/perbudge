/**
 * Full backup to one CSV and restore from it. Server code only: it takes a user
 * id. Restore only ever adds what is missing; it never edits or deletes.
 */
import { createHash } from "crypto";
import mongoose from "mongoose";
import Transaction from "@/lib/models/transaction";
import UserCategory from "@/lib/models/category";
import Account from "@/lib/models/account";
import Loan from "@/lib/models/loan";
import Ledger from "@/lib/models/ledger";
import RecurringBill from "@/lib/models/recurring-bill";
import AiNote from "@/lib/models/ai-note";
import User from "@/lib/models/user";
import { getCategoriesForUserId } from "@/lib/categories-store";
import { istDateKey } from "@/lib/time";
import { parseCsv, toCsv, type CsvRow } from "@/lib/data/csv";
import { fingerprint } from "@/lib/data/import-rows";
import { ImportError, insertSkippingDuplicates } from "@/lib/data/bulk-import";

export const BACKUP_HEADER = [
  "record_type",
  "id",
  "date",
  "type",
  "amount",
  "category",
  "payment_mode",
  "description",
  "counterparty",
  "tags",
  "recurring",
  "account_id",
  "details",
] as const;

const MAX_RESTORE_ROWS = 50_000;

/** Fields copied for each record type. Anything else in a file is ignored. */
const DETAIL_FIELDS = {
  category: ["slug", "label", "icon", "color", "kind", "order", "isDefault"],
  account: ["name", "type", "creditLimit", "billingCycleDay", "dueDay", "last4", "openingBalance", "color", "isDefault", "archived"],
  loan: ["name", "lender", "principal", "emiAmount", "interestRate", "tenureMonths", "emisPaid", "dueDay", "startDate", "category", "status", "notes", "accountId"],
  ledger: ["kind", "direction", "counterpartyName", "amount", "settledAmount", "description", "date", "dueDate", "status"],
  bill: ["name", "amount", "dayOfMonth", "category", "accountId", "remindDaysBefore", "active", "lastPaidMonth"],
  ai_note: ["kind", "title", "body", "period", "dismissed"],
  settings: ["monthlyIncome", "monthlyBudget", "savingsTargetPct", "budgetMethod", "financialGoals", "categoryBudgets", "plannedExpenses"],
} as const;

type Doc = Record<string, unknown> & { _id?: unknown };

const pick = (source: object, fields: readonly string[]) =>
  Object.fromEntries(
    fields.flatMap((f) => {
      const value = (source as Record<string, unknown>)[f];
      return value === undefined || value === null ? [] : [[f, value]];
    })
  );

export async function buildBackupCsv(userId: mongoose.Types.ObjectId): Promise<string> {
  const [user, categories, accounts, loans, ledger, transactions, bills, notes] = await Promise.all([
    User.findById(userId).lean(),
    UserCategory.find({ userId }).sort({ order: 1 }).lean(),
    Account.find({ userId }).lean(),
    Loan.find({ userId }).lean(),
    Ledger.find({ userId }).sort({ date: 1 }).lean(),
    Transaction.find({ userId }).sort({ date: 1 }).lean(),
    RecurringBill.find({ userId }).lean(),
    AiNote.find({ userId }).sort({ createdAt: 1 }).lean(),
  ]);

  const detailRows = (type: Exclude<keyof typeof DETAIL_FIELDS, "settings">, docs: object[]) =>
    docs.map((d) => ({
      record_type: type,
      id: String((d as Doc)._id),
      details: JSON.stringify(pick(d, DETAIL_FIELDS[type])),
    }));

  return toCsv(BACKUP_HEADER, [
    ...(user ? [{ record_type: "settings", details: JSON.stringify(pick(user, DETAIL_FIELDS.settings)) }] : []),
    ...detailRows("category", categories),
    ...detailRows("account", accounts),
    ...detailRows("loan", loans),
    ...detailRows("ledger", ledger),
    ...detailRows("bill", bills),
    ...detailRows("ai_note", notes),
    ...transactions.map((t) => ({
      record_type: "transaction",
      id: String(t._id),
      date: new Date(t.date).toISOString(),
      type: t.type,
      amount: t.amount,
      category: t.category,
      payment_mode: t.paymentMode,
      description: t.note,
      counterparty: t.counterparty,
      tags: t.tags?.join(";"),
      recurring: t.isRecurring ? "yes" : "no",
      account_id: t.accountId ? String(t.accountId) : "",
      // The import key, and what it pays for (an EMI, a card bill, a debt, a bill).
      details:
        t.importKey || t.link
          ? JSON.stringify({
              ...(t.importKey ? { importKey: t.importKey } : {}),
              ...(t.link ? { link: { kind: t.link.kind, id: String(t.link.id) } } : {}),
            })
          : "",
    })),
  ]);
}

function details(row: CsvRow): Record<string, unknown> {
  if (!row.values.details) return {};
  try {
    const value = JSON.parse(row.values.details);
    return value && typeof value === "object" ? value : {};
  } catch {
    throw new ImportError(`Line ${row.line}: the details column is damaged.`);
  }
}

/** Same id in another account on this server: derive a stable replacement. */
const derivedId = (userId: unknown, id: string) =>
  createHash("sha1").update(`${userId}:${id}`).digest("hex").slice(0, 24);

export interface Tally {
  added: number;
  /** Already there. */
  skipped: number;
  /** Rows that could not be read. */
  invalid: number;
}

/**
 * Adds the records that are missing. A record counts as present if its id is
 * already here, or (failing that) if an otherwise unmatched record has the same
 * content, such as a loan that was deleted and typed in again by hand.
 */
async function restoreCollection<T>(
  model: mongoose.Model<T>,
  userId: mongoose.Types.ObjectId,
  incoming: Doc[],
  contentKey: (doc: Doc) => string,
  dryRun: boolean
): Promise<Tally & { ids: Map<string, string> }> {
  const ids = new Map<string, string>();
  const tally = { added: 0, skipped: 0, invalid: 0, ids };
  if (!incoming.length) return tally;

  const mine = (await model.find({ userId } as object).lean()) as unknown as Doc[];
  const mineById = new Set(mine.map((d) => String(d._id)));

  const wanted = incoming.flatMap((d) => (d._id ? [String(d._id), derivedId(userId, String(d._id))] : []));
  const elsewhere = new Set(
    ((await model.find({ _id: { $in: wanted } } as object).select("_id").lean()) as unknown as Doc[])
      .map((d) => String(d._id))
      .filter((id) => !mineById.has(id))
  );

  const unmatched: Doc[] = [];
  const claimed = new Set<string>();
  for (const doc of incoming) {
    const id = doc._id ? String(doc._id) : "";
    const present = [id, id && derivedId(userId, id)].find((x) => x && mineById.has(x));
    if (present) {
      ids.set(id, present);
      claimed.add(present);
      tally.skipped++;
    } else unmatched.push(doc);
  }

  const byContent = new Map<string, string[]>();
  for (const d of mine) {
    if (claimed.has(String(d._id))) continue;
    const key = contentKey(d);
    byContent.set(key, [...(byContent.get(key) ?? []), String(d._id)]);
  }

  const docs: Doc[] = [];
  for (const doc of unmatched) {
    const id = doc._id ? String(doc._id) : "";
    const same = byContent.get(contentKey(doc))?.shift();
    if (same) {
      if (id) ids.set(id, same);
      tally.skipped++;
      continue;
    }
    const newId = !id
      ? new mongoose.Types.ObjectId().toString()
      : elsewhere.has(id)
        ? derivedId(userId, id)
        : id;
    const next = { ...doc, _id: newId, userId };
    const valid = await new model(next).validate().then(() => true, () => false);
    if (!valid) {
      tally.invalid++;
      continue;
    }
    if (id) ids.set(id, newId);
    docs.push(next);
  }

  if (dryRun || !docs.length) tally.added = docs.length;
  else {
    tally.added = await insertSkippingDuplicates(model, docs);
    tally.skipped += docs.length - tally.added;
  }
  return tally;
}

const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();
const day = (v: unknown) => (v ? istDateKey(new Date(v as string)) : "");
const validId = (v: string | undefined) => (v && /^[a-f0-9]{24}$/i.test(v) ? v.toLowerCase() : undefined);

export interface RestoreSummary {
  transactions: Tally;
  categories: Tally;
  accounts: Tally;
  loans: Tally;
  ledger: Tally;
  bills: Tally;
  notes: Tally;
  /** Settings that were blank here and get filled from the file. */
  settings: string[];
}

export async function restoreBackup(
  userId: mongoose.Types.ObjectId,
  csv: string,
  { dryRun }: { dryRun: boolean }
): Promise<RestoreSummary> {
  const { header, rows } = parseCsv(csv);
  if (!header.includes("record_type")) {
    throw new ImportError("This is not a Perbudge backup. For a plain list of transactions use Bulk upload.");
  }
  if (rows.length > MAX_RESTORE_ROWS) throw new ImportError("This backup is too large to restore.");

  const of = (type: string) => rows.filter((r) => r.values.record_type === type);
  const fromDetails = (type: "category" | "account" | "loan" | "ledger" | "bill" | "ai_note"): Doc[] =>
    of(type).map((r) => ({ ...pick(details(r), DETAIL_FIELDS[type]), _id: validId(r.values.id) }));

  // Seeds the default categories first, so they are matched and not duplicated.
  await getCategoriesForUserId(userId);

  const accounts = await restoreCollection(
    Account, userId, fromDetails("account"), (d) => `${lower(d.name)}|${d.type}`, dryRun
  );

  const slugs = new Set(
    (await UserCategory.find({ userId }).select("slug").lean()).map((c) => c.slug)
  );
  const mineCategories = await UserCategory.find({ userId }).select("label").lean();
  const labels = new Set(mineCategories.map((c) => lower(c.label)));
  // A renamed category keeps its old slug, which may clash with a default here.
  const categoryDocs = fromDetails("category").map((d) => {
    if (labels.has(lower(d.label))) return d;
    const base = String(d.slug ?? "category");
    let slug = base;
    for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;
    slugs.add(slug);
    return { ...d, slug };
  });
  const categories = await restoreCollection(
    UserCategory, userId, categoryDocs, (d) => lower(d.label), dryRun
  );

  // A card an EMI is charged to keeps pointing at the same card after the ids change.
  const toCard = (d: Doc): Doc => {
    const { accountId, ...rest } = d;
    const mapped = accountId ? accounts.ids.get(String(accountId)) : undefined;
    return mapped ? { ...rest, accountId: mapped } : rest;
  };
  const loans = await restoreCollection(
    Loan, userId, fromDetails("loan").map(toCard), (d) => `${lower(d.name)}|${d.principal}|${d.tenureMonths}`, dryRun
  );
  const ledger = await restoreCollection(
    Ledger, userId, fromDetails("ledger"),
    (d) => `${lower(d.counterpartyName)}|${d.direction}|${d.amount}|${day(d.date)}`, dryRun
  );

  const bills = await restoreCollection(
    RecurringBill, userId, fromDetails("bill").map(toCard), (d) => `${lower(d.name)}|${d.amount}|${d.dayOfMonth}`, dryRun
  );
  const notes = await restoreCollection(
    AiNote, userId, fromDetails("ai_note"), (d) => `${lower(d.title)}|${lower(d.body)}`, dryRun
  );

  // Where each kind of link points now, after any id changes.
  const linkTargets: Record<string, Map<string, string>> = {
    loan: loans.ids,
    card_bill: accounts.ids,
    owed: ledger.ids,
    bill: bills.ids,
  };

  const txDocs: Doc[] = of("transaction").map((r) => {
    const v = r.values;
    const accountId = validId(v.account_id);
    const extra = details(r);
    const importKey = extra.importKey;
    // Dropped, not left dangling, when what it pointed at is not in the file.
    const link = extra.link as { kind?: string; id?: string } | undefined;
    const linkId = link?.kind && link.id ? linkTargets[link.kind]?.get(String(link.id)) : undefined;
    return {
      ...(link?.kind && linkId ? { link: { kind: link.kind, id: linkId } } : {}),
      _id: validId(v.id),
      date: v.date,
      type: v.type,
      amount: Number(v.amount) > 0 ? Number(v.amount) : undefined,
      category: v.category,
      paymentMode: v.payment_mode || "cash",
      note: v.description,
      counterparty: v.counterparty || undefined,
      tags: v.tags ? v.tags.split(";").filter(Boolean) : [],
      isRecurring: v.recurring === "yes",
      accountId: accountId ? (accounts.ids.get(accountId) ?? accountId) : undefined,
      ...(typeof importKey === "string" ? { importKey } : {}),
    };
  });
  if (!dryRun) await Transaction.init();
  const transactions = await restoreCollection(
    Transaction, userId, txDocs,
    (d) => fingerprint({ date: day(d.date), type: String(d.type), amount: Number(d.amount), description: String(d.note ?? "") }),
    dryRun
  );

  // Settings: fill the blanks only, never overwrite what is set now.
  const settingsRow = of("settings")[0];
  const filled: string[] = [];
  if (settingsRow) {
    const saved = pick(details(settingsRow), DETAIL_FIELDS.settings);
    const user = await User.findById(userId);
    if (user) {
      for (const [field, value] of Object.entries(saved)) {
        const current = user.get(field);
        const blank =
          current === undefined || current === null || current === "" ||
          (Array.isArray(current) && !current.length) ||
          (field === "savingsTargetPct" && current === 20);
        if (!blank || JSON.stringify(value) === JSON.stringify(current) || (Array.isArray(value) && !value.length)) continue;
        user.set(field, value);
        filled.push(field);
      }
      if (filled.length && !dryRun) {
        await user.validate(filled);
        await user.save({ validateModifiedOnly: true });
      }
    }
  }

  const tally = ({ added, skipped, invalid }: Tally) => ({ added, skipped, invalid });
  return {
    transactions: tally(transactions),
    categories: tally(categories),
    accounts: tally(accounts),
    loans: tally(loans),
    ledger: tally(ledger),
    bills: tally(bills),
    notes: tally(notes),
    settings: filled,
  };
}
