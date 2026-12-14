/**
 * What lets the chat answer about any period: a short 12-month overview that is
 * always sent, and a lookup the model can call. The database does the adding up;
 * the model only explains the result.
 *
 * Server code only: these take a user id.
 */
import { Type, type FunctionDeclaration } from "@google/genai";
import type mongoose from "mongoose";
import Transaction from "@/lib/models/transaction";
import type { Toolbox } from "@/lib/ai/client";
import { displayTitle, titleKey } from "@/lib/display-title";
import { formatINR } from "@/lib/finance";
import { hiddenRegexes } from "@/lib/hidden-categories";
import { IST_TIMEZONE, istDateKey, istMidnight, istMonthStart, istParts } from "@/lib/time";

type UserId = mongoose.Types.ObjectId;

const TYPES = ["expense", "income", "transfer"] as const;
type TxType = (typeof TYPES)[number];

const round = (n: number) => Math.round(n * 100) / 100;

const monthOf = { $dateToString: { format: "%Y-%m", date: "$date", timezone: IST_TIMEZONE } };

const monthLabel = (key: string) =>
  new Date(`${key}-15T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

/* ── Overview ─────────────────────────────────────────────────── */

interface OverviewRow {
  _id: { month: string; type: TxType; category: string };
  total: number;
}

/** About 30 lines however many entries there are. "" when there is nothing. */
export async function yearOverview(userId: UserId): Promise<string> {
  const [rows, first, categories] = await Promise.all([
    Transaction.aggregate<OverviewRow>([
      { $match: { userId, date: { $gte: istMonthStart(-11) }, type: { $in: ["expense", "income"] } } },
      {
        $group: {
          _id: { month: monthOf, type: "$type", category: { $toLower: "$category" } },
          total: { $sum: "$amount" },
        },
      },
    ]),
    Transaction.findOne({ userId }).sort({ date: 1 }).select("date").lean(),
    Transaction.distinct("category", { userId }),
  ]);
  if (!first) return "";

  const months = new Map<string, { expense: number; income: number }>();
  for (const r of rows) {
    const m = months.get(r._id.month) ?? { expense: 0, income: 0 };
    m[r._id.type as "expense" | "income"] += r.total;
    months.set(r._id.month, m);
  }

  const categoryTotals = (since: string) => {
    const totals = new Map<string, number>();
    for (const r of rows) {
      if (r._id.type === "expense" && r._id.month >= since) {
        totals.set(r._id.category, (totals.get(r._id.category) ?? 0) + r.total);
      }
    }
    return [...totals]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([category, total]) => `${category} ${formatINR(round(total))}`)
      .join(", ");
  };

  const { year, month } = istParts();
  const january = `${year}-01`;
  // India's financial year starts in April.
  const april = `${month >= 3 ? year : year - 1}-04`;

  const lines = [
    `LAST 12 MONTHS (EMIs not included). Records start on ${istDateKey(first.date)}.`,
    ...[...months.keys()]
      .sort()
      .map((k) => {
        const m = months.get(k)!;
        return `- ${monthLabel(k)}: spent ${formatINR(round(m.expense))}, income ${formatINR(round(m.income))}`;
      }),
  ];
  const thisYear = categoryTotals(january);
  const thisFy = categoryTotals(april);
  if (thisYear) lines.push(`Spending by category since 1 January ${year}: ${thisYear}`);
  if (thisFy) lines.push(`Spending by category this financial year (since ${monthLabel(april)}): ${thisFy}`);
  const names = [...new Set(categories.map((c) => c.toLowerCase()))].slice(0, 60);
  lines.push(`Categories in use: ${names.join(", ")}`);
  return lines.join("\n");
}

/* ── Lookup ───────────────────────────────────────────────────── */

const DECLARATION: FunctionDeclaration = {
  name: "lookup_transactions",
  description:
    "Exact totals from the user's own records, over any period. Returns totals, a month, category and payee breakdown, and the largest entries. An entry counts if its category is listed OR its note or payee contains one of the search words. With neither, every entry of that type in the period counts.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      from: { type: Type.STRING, description: "First day, YYYY-MM-DD. Omit for the start of the records." },
      to: { type: Type.STRING, description: "Last day, YYYY-MM-DD. Omit for today." },
      type: {
        type: Type.STRING,
        enum: [...TYPES, "any"],
        description:
          "Defaults to expense, or any when only search words are given. transfer is money lent, borrowed or moved between own accounts.",
      },
      categories: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Category names to count." },
      search: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: "Words matched against the start of words in the note and payee, e.g. irctc, uber, swiggy.",
      },
    },
  },
};

const day = (value: unknown): [number, number, number] | null => {
  const match = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  return match ? [Number(match[1]), Number(match[2]) - 1, Number(match[3])] : null;
};

const words = (value: unknown, limit: number) =>
  (Array.isArray(value) ? value : [])
    .map((v) => String(v).trim().slice(0, 40))
    .filter((v) => v.length >= 2)
    .slice(0, limit);

/** `rows` summed by `name`, largest first. */
function breakdown<R extends { type: TxType; total: number; count: number }>(
  rows: R[],
  name: (row: R) => string,
  { byType, key = name }: { byType: boolean; key?: (row: R) => string }
) {
  const groups = new Map<string, { name: string; type?: TxType; total: number; count: number }>();
  for (const row of rows) {
    const id = `${row.type}:${key(row)}`;
    const group = groups.get(id) ?? { name: name(row), ...(byType && { type: row.type }), total: 0, count: 0 };
    group.total += row.total;
    group.count += row.count;
    groups.set(id, group);
  }
  return [...groups.values()].map((g) => ({ ...g, total: round(g.total) })).sort((a, b) => b.total - a.total);
}

export async function lookupTransactions(userId: UserId, args: Record<string, unknown>) {
  const categories = words(args.categories, 20);
  const search = words(args.search, 30);
  // A name alone may be money lent or moved, not only spent.
  const fallback = search.length && !categories.length ? "any" : "expense";
  const type = [...TYPES, "any"].includes(args.type as TxType) ? (args.type as TxType | "any") : fallback;
  const from = day(args.from);
  const to = day(args.to) ?? day(istDateKey())!;

  const filter: Record<string, unknown> = {
    userId,
    date: {
      ...(from && { $gte: istMidnight(...from) }),
      $lt: istMidnight(to[0], to[1], to[2] + 1),
    },
    ...(type !== "any" && { type }),
  };
  const either: Record<string, unknown>[] = [];
  if (categories.length) either.push({ category: { $in: hiddenRegexes(categories) } });
  if (search.length) {
    const escaped = search.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const pattern = new RegExp(`(?:^|[^a-z0-9])(?:${escaped.join("|")})`, "i");
    either.push({ note: pattern }, { counterparty: pattern });
  }
  if (either.length) filter.$or = either;

  const sum = { total: { $sum: "$amount" }, count: { $sum: 1 } };
  const grouped = <T>(by: Record<string, unknown>) =>
    Transaction.aggregate<{ _id: T; total: number; count: number }>([
      { $match: filter },
      { $group: { _id: { type: "$type", ...by }, ...sum } },
    ]).then((rows) => rows.map((r) => ({ ...r._id, total: r.total, count: r.count })));

  const [months, byCategory, titles, largest] = await Promise.all([
    grouped<{ type: TxType; month: string }>({ month: monthOf }),
    grouped<{ type: TxType; category: string }>({ category: { $toLower: "$category" } }),
    grouped<{ type: TxType; note?: string; counterparty?: string }>({ note: "$note", counterparty: "$counterparty" }),
    Transaction.find(filter).sort({ amount: -1 }).limit(10).lean(),
  ]);

  const byType = type === "any";
  const title = (r: { note?: string; counterparty?: string }) =>
    displayTitle(r.note, r.counterparty).slice(0, 60) || "(no description)";

  return {
    period: { from: from ? args.from : "start of records", to: istDateKey(istMidnight(...to)) },
    counted: {
      type,
      categories: categories.length ? categories : undefined,
      searchWords: search.length ? search : undefined,
    },
    totals: breakdown(months, (r) => r.type, { byType: false }),
    byMonth: breakdown(months, (r) => r.month, { byType }).sort((a, b) => a.name.localeCompare(b.name)).slice(-36),
    byCategory: breakdown(byCategory, (r) => r.category, { byType }).slice(0, 15),
    byPayee: breakdown(titles, title, { byType, key: (r) => titleKey(title(r)) }).slice(0, 12),
    largest: largest.map((t) => ({
      date: istDateKey(t.date),
      type: t.type,
      amount: t.amount,
      category: t.category,
      note: title(t),
    })),
  };
}

/** The lookup, tied to one user: the model can't choose whose records it reads. */
export function moneyTools(userId: UserId): Toolbox {
  return {
    declarations: [DECLARATION],
    call: async (name, args) =>
      name === DECLARATION.name ? lookupTransactions(userId, args) : { error: "Unknown tool." },
  };
}
