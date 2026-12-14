"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Download, FileUp, Loader2, Repeat, Search, Trash2, Undo2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  addToDraft,
  completeDraft,
  discardDraft,
  finishImport,
  getDraft,
  getImportContext,
  importExcluded,
  importOwed,
  importRedate,
  importRows,
  markDraftMonth,
  saveDraft,
  saveDraftChanges,
  startImport,
  undoImport,
} from "@/app/actions/data";
import type { BatchSummary, ContextPage, RowItem } from "@/lib/data/bulk-import";
import type { DraftPage, DraftRowData, RowChange } from "@/lib/data/import-draft";
import { parseCsv, recordsToRows } from "@/lib/data/csv";
import {
  IMPORT_HEADER,
  matchImport,
  parseImportRow,
  REQUIRED_HEADER,
  type ImportRow,
  type MatchedRow,
  type MatchStatus,
  type RowEdit,
} from "@/lib/data/import-rows";
import { monthlyPayments, recurringKey } from "@/lib/data/recurring";
import { buildTemplate, excelDate, readXlsx } from "@/lib/data/xlsx";
import { UNCATEGORIZED } from "@/lib/categories";
import { displayTitle, titleKey } from "@/lib/display-title";
import { formatINR } from "@/lib/finance";
import { cn } from "@/lib/utils";

/** Rows per request. */
const CHUNK = 1000;
const PAGE_SIZE = 100;
const MAX_FILE_BYTES = 30_000_000;

type Action = "add" | "skip" | "owed" | "redate";
type Filter = "all" | "uncategorized" | MatchStatus;
type Draft = NonNullable<DraftPage["draft"]>;
type Progress = { label: string; done: number; total: number; started: number; now: number };

const HINT: Record<Exclude<MatchStatus, "new">, { label: string; className: string }> = {
  check: { label: "Needs check", className: "text-amber-700 dark:text-amber-400" },
  moved: { label: "Added on another date", className: "text-sky-700 dark:text-sky-400" },
  duplicate: { label: "Already added", className: "text-muted-foreground" },
  excluded: { label: "Left out before", className: "text-muted-foreground" },
};

/** Sign, word and colour, so money in and out can't be confused. */
const TYPE = {
  expense: { label: "Expense", sign: "−", amount: "text-red-600 dark:text-red-400" },
  income: { label: "Income", sign: "+", amount: "text-emerald-600 dark:text-emerald-400" },
  transfer: { label: "Transfer", sign: "", amount: "text-muted-foreground" },
};

const SAMPLE_ROWS = [
  ["2026-11-01", "income", "65000", "Salary", "November salary", "cash", "Acme Ltd", "", "no"],
  ["2026-11-02", "expense", "18000", "Rent", "House rent", "cash", "Landlord", "", "yes"],
  ["2026-11-03", "expense", "20", "Food", "Chai", "cash", "", "", "no"],
  ["2026-11-05", "expense", "1450.50", "Shopping", "School shoes", "credit_card", "Bata", "kids;school", "no"],
];

const clock = () => Date.now();
const count = (n: number) => n.toLocaleString("en-IN");

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { ...options, timeZone: "UTC" });
const monthName = (month: string, style: "long" | "short" = "long") =>
  format(`${month}-01`, style === "long" ? { month: "long", year: "numeric" } : { month: "short", year: "2-digit" });

function timeLeft(p: Progress) {
  if (!p.done) return "estimating time…";
  const seconds = (((p.now - p.started) / p.done) * (p.total - p.done)) / 1000;
  return seconds < 60 ? "less than a minute left" : `about ${Math.ceil(seconds / 60)} min left`;
}

type Result = { success: true; data?: unknown } | { success: false; error: string };
function unwrap<T extends Result>(res: T): Extract<T, { success: true }> {
  if (!res.success) throw new Error((res as { error: string }).error);
  return res as Extract<T, { success: true }>;
}
const reason = (err: unknown) => (err instanceof Error && err.message ? err.message : "The connection dropped.");

/** Turns the chosen file into checked rows. Throws a message fit to show. */
async function readRows(file: File) {
  if (file.size > MAX_FILE_BYTES) throw new Error("The file is too large (30 MB at most).");
  const name = file.name.toLowerCase();
  if (name.endsWith(".xls")) throw new Error("Save the file as .xlsx in Excel, then upload it again.");

  let table: ReturnType<typeof parseCsv>;
  if (name.endsWith(".xlsx")) {
    let sheet;
    try {
      sheet = await readXlsx(await file.arrayBuffer());
    } catch {
      throw new Error("Couldn't read that Excel file. Use the sample file and upload it again.");
    }
    table = recordsToRows(sheet.records);
    for (const r of table.rows) r.values.date = excelDate(r.values.date ?? "", sheet.date1904);
  } else {
    table = parseCsv(await file.text());
  }

  if (table.header.includes("record_type")) throw new Error("This is a backup file. Use Restore in Settings.");
  const missing = REQUIRED_HEADER.filter((h) => !table.header.includes(h));
  if (missing.length) throw new Error(`Missing column: ${missing.join(", ")}. Download the sample to see the format.`);
  if (!table.rows.length) throw new Error("The file has no rows.");

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const valid: ImportRow[] = [];
  const errors: { line: number; error: string }[] = [];
  for (const raw of table.rows) {
    const parsed = parseImportRow(raw, today);
    if ("error" in parsed) errors.push(parsed);
    else valid.push(parsed);
  }
  if (!valid.length) throw new Error(`No rows could be read. Line ${errors[0].line}: ${errors[0].error}.`);
  return { valid, errors };
}

/** Matches the draft's rows (as they are in the file) against the account. */
async function matchAgainstAccount(items: DraftRowData[]) {
  const rows = items.map((i) => i.row);
  let from = rows[0].date;
  let to = from;
  for (const r of rows) {
    if (r.date < from) from = r.date;
    if (r.date > to) to = r.date;
  }
  // Look a few days either side, for entries logged on a different date.
  const shift = (date: string, days: number) =>
    new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

  const entries: ContextPage["entries"] = [];
  const takenKeys = new Set<string>();
  const remembered = new Set<string>();
  let cursor: ContextPage["next"] | undefined;
  do {
    const { data } = unwrap(await getImportContext(shift(from, -3), shift(to, 3), cursor ?? undefined));
    for (const e of data.entries) entries.push(e);
    for (const k of data.takenKeys) takenKeys.add(k);
    for (const k of data.remembered) remembered.add(k);
    cursor = data.next;
  } while (cursor);

  return matchImport(rows, entries, takenKeys, remembered);
}

async function fetchDraft(): Promise<{ draft: Draft; items: DraftRowData[] } | null> {
  const items: DraftRowData[] = [];
  let after: number | undefined;
  for (;;) {
    const { data } = unwrap(await getDraft(after));
    if (!data.draft) return null;
    for (const r of data.rows) items.push(r);
    if (data.next === null) return items.length ? { draft: data.draft, items } : null;
    after = data.next;
  }
}

const effective = (m: MatchedRow, item: DraftRowData): ImportRow => ({ ...m.row, ...item.edit });
const actionOf = (m: MatchedRow, item: DraftRowData): Action =>
  (item.action as Action | undefined) ?? (m.status === "new" ? "add" : "skip");

export function ImportPanel({ categories, batches }: { categories: string[]; batches: BatchSummary[] }) {
  const input = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<"loading" | "idle" | "review" | "running">("loading");
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [items, setItems] = useState<DraftRowData[]>([]);
  const [matches, setMatches] = useState<MatchedRow[]>([]);
  const [month, setMonth] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  /** Offered after a title or category change: the other rows with that title. */
  const [offer, setOffer] = useState<{
    row: number;
    title: string;
    others: number[];
    edit: Pick<RowEdit, "description" | "category">;
  } | null>(null);
  const [who, setWho] = useState("");
  const [progress, setProgress] = useState<Progress>({ label: "", done: 0, total: 0, started: 0, now: 0 });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /** Loads the saved file and works out what each row is. */
  const reload = async (preferred?: string) => {
    const saved = await fetchDraft();
    if (!saved) {
      setDraft(null);
      setItems([]);
      setMatches([]);
      setStage("idle");
      return;
    }
    const matched = await matchAgainstAccount(saved.items);
    const months = [...new Set(matched.map((m) => m.row.date.slice(0, 7)))].sort();
    setDraft(saved.draft);
    setItems(saved.items);
    setMatches(matched);
    setOffer(null);
    setMonth(preferred && months.includes(preferred) ? preferred : (months.find((m) => !saved.draft.done.includes(m)) ?? months[0]));
    setStage("review");
  };

  const fail = (err: unknown) => {
    setError(reason(err));
    setStage("idle");
  };

  // Pick up where the user left off.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    reload().catch(fail);
  });

  // Closing the tab half way would leave the file partly saved.
  useEffect(() => {
    if (stage !== "running") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [stage]);

  const pickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the same file can be picked again
    if (!file) return;
    if (draft && !confirm(`Replace "${draft.fileName}" with this file? Changes not yet imported are lost.`)) return;
    setError(null);
    setNotice(null);
    setBusy("Reading your file…");
    try {
      const { valid, errors } = await readRows(file);
      const id = unwrap(await saveDraft(file.name, errors)).data;
      for (let at = 0; at < valid.length; at += CHUNK) {
        setBusy(`Saving your file… ${count(at)} of ${count(valid.length)}`);
        unwrap(await addToDraft(id, valid.slice(at, at + CHUNK)));
      }
      unwrap(await completeDraft(id));
      setBusy("Comparing with what you've logged…");
      setFilter("all");
      setSearch("");
      setPage(0);
      await reload();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const downloadTemplate = () => {
    const bytes = buildTemplate(IMPORT_HEADER, SAMPLE_ROWS, categories);
    const url = URL.createObjectURL(
      new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "perbudge-import.xlsx";
    a.click();
    URL.revokeObjectURL(url);
  };

  /** Applies changes on screen and saves them to the draft. */
  const change = (indexes: number[], patch: (i: number) => { edit?: RowEdit; action?: Action; who?: string }) => {
    if (!draft || !indexes.length) return;
    const patches = new Map(indexes.map((i) => [i, patch(i)]));
    setItems((list) =>
      list.map((item, i) => {
        const p = patches.get(i);
        return p ? { ...item, ...p, edit: p.edit ? { ...item.edit, ...p.edit } : item.edit } : item;
      })
    );
    const changes: RowChange[] = [...patches].map(([i, p]) => ({
      line: items[i].row.line,
      ...p,
      edit: p.edit ? { ...items[i].edit, ...p.edit } : undefined,
    }));
    const save = async () => {
      for (let at = 0; at < changes.length; at += CHUNK) {
        unwrap(await saveDraftChanges(draft.id, changes.slice(at, at + CHUNK)));
      }
    };
    save().catch((err) => setError(`Your change wasn't saved. ${reason(err)}`));
  };

  const monthOf = (m: MatchedRow) => m.row.date.slice(0, 7);
  const months = [...new Set(matches.map(monthOf))].sort();
  const indexesOf = (wanted: string) => matches.flatMap((m, i) => (monthOf(m) === wanted ? [i] : []));
  const picked = (indexes: number[]) => indexes.filter((i) => actionOf(matches[i], items[i]) !== "skip").length;

  /** Imports the chosen rows, one month after another. */
  const importMonths = async (chosen: string[]) => {
    if (!draft) return;
    setError(null);
    setNotice(null);

    const plans = chosen.map((m) => {
      const adds: RowItem[] = [];
      const owed = new Map<string, RowItem[]>();
      const redates: { id: string; date: string; key: string }[] = [];
      const excluded: string[] = [];
      for (const i of indexesOf(m)) {
        const match = matches[i];
        const action = actionOf(match, items[i]);
        const row = effective(match, items[i]);
        const item: RowItem = { row, key: match.key, original: match.row };
        if (action === "add") adds.push(item);
        else if (action === "owed") {
          const name = (items[i].who || who).trim();
          if (!name) throw new Error(`Enter who the money is with for "${row.description}".`);
          owed.set(name, [...(owed.get(name) ?? []), item]);
        } else if (action === "redate" && match.match) {
          redates.push({ id: match.match.id, date: row.date, key: match.identity });
        } else if (match.status === "new") excluded.push(match.identity);
      }
      const total = adds.length + redates.length + excluded.length + [...owed.values()].reduce((n, l) => n + l.length, 0);
      return { month: m, adds, owed, redates, excluded, total };
    });

    const total = plans.reduce((n, p) => n + p.total, 0);
    const started = clock();
    let done = 0;
    let added = 0;
    let toOwed = 0;
    let redated = 0;
    const step = (label: string, n = 0) => {
      done += n;
      setProgress({ label, done, total, started, now: clock() });
    };
    step("");
    setStage("running");

    try {
      for (const p of plans) {
        const label = monthName(p.month);
        if (p.total) {
          const batch = unwrap(
            await startImport(`${draft.fileName} · ${label}`, { draftId: draft.id, month: p.month })
          ).data;
          const inChunks = async <T,>(list: T[], send: (part: T[]) => Promise<void>) => {
            for (let at = 0; at < list.length; at += CHUNK) {
              const part = list.slice(at, at + CHUNK);
              step(label);
              await send(part);
              step(label, part.length);
            }
          };
          await inChunks(p.adds, async (part) => {
            added += unwrap(await importRows(batch, part)).data.added;
          });
          for (const [name, list] of p.owed) {
            await inChunks(list, async (part) => {
              toOwed += unwrap(await importOwed(batch, name, part)).data.added;
            });
          }
          await inChunks(p.redates, async (part) => {
            redated += unwrap(await importRedate(batch, part)).data.changed;
          });
          await inChunks(p.excluded, async (part) => {
            unwrap(await importExcluded(batch, part));
          });
        }
        unwrap(await markDraftMonth(draft.id, p.month));
      }
      const what = chosen.length === 1 ? monthName(chosen[0]) : `${chosen.length} months`;
      setNotice(
        `${what} done: ${count(added)} added` +
          (toOwed ? `, ${count(toOwed)} to Money Owed` : "") +
          (redated ? `, ${count(redated)} dates updated` : "") +
          "."
      );
    } catch (err) {
      setError(`${reason(err)} Some rows may not be saved. Press Import again: saved rows are skipped.`);
    }

    try {
      await finishImport();
      setFilter("all");
      setSearch("");
      setPage(0);
      // Stay on the month if it failed; otherwise move to the next one to do.
      await reload(chosen.length === 1 ? months.find((m) => m > chosen[0]) : undefined);
    } catch (err) {
      fail(err);
    }
  };

  const tryImport = (chosen: string[]) => importMonths(chosen).catch((err) => setError(reason(err)));

  const undo = async (b: BatchSummary) => {
    if (!confirm(`Undo "${b.fileName}"? This removes what it added, including any you edited since.`)) return;
    setBusy("Undoing…");
    setError(null);
    setNotice(null);
    try {
      unwrap(await undoImport(b.id));
      await reload(month);
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(null);
    }
  };

  const discard = async () => {
    if (!draft || !confirm(`Remove "${draft.fileName}" from this page? What you already imported stays.`)) return;
    setBusy("Removing…");
    try {
      unwrap(await discardDraft());
      setNotice(null);
      await reload();
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(null);
    }
  };

  /** Closes a file that has been dealt with, so the page is ready for the next. */
  const complete = async () => {
    if (!draft) return;
    const left = months.filter((m) => !draft.done.includes(m)).length;
    if (
      left &&
      !confirm(
        `${left} ${left === 1 ? "month isn't" : "months aren't"} imported from "${draft.fileName}". Mark it complete anyway? What you already imported stays.`
      )
    ) {
      return;
    }
    setBusy("Finishing…");
    setError(null);
    try {
      unwrap(await discardDraft());
      await reload();
      setNotice("Import marked complete. You can upload another file.");
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(null);
    }
  };

  /* ── The month on screen ──────────────────────────────────────── */

  const done = draft?.done ?? [];
  const inMonth = stage === "review" ? indexesOf(month) : [];
  // Only rows still to be imported: marking can't change what's already saved.
  const toImport = matches.map((m, i) => (done.includes(monthOf(m)) ? null : i)).filter((i) => i !== null);
  const fileRows = stage === "review" ? matches.map((m, i) => effective(m, items[i])) : [];
  const monthly = monthlyPayments(fileRows);
  const setRecurring = (indexes: number[], isRecurring: boolean) => change(indexes, () => ({ edit: { isRecurring } }));
  const isUnset = (i: number) => effective(matches[i], items[i]).category === UNCATEGORIZED;
  const passes = (i: number, f: Filter) =>
    f === "all" ? true : f === "uncategorized" ? isUnset(i) : matches[i].status === f;
  const term = search.trim().toLowerCase();
  const shown = inMonth
    .filter((i) => {
      if (!passes(i, filter)) return false;
      if (!term) return true;
      const r = effective(matches[i], items[i]);
      return `${r.description} ${r.counterparty} ${r.category} ${r.amount}`.toLowerCase().includes(term);
    })
    // Newest day first is how the Transactions page reads too.
    .sort((a, b) => matches[b].row.date.localeCompare(matches[a].row.date) || a - b);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = shown.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  const days: { date: string; rows: number[] }[] = [];
  for (const i of visible) {
    const date = matches[i].row.date;
    if (days.at(-1)?.date !== date) days.push({ date, rows: [] });
    days.at(-1)!.rows.push(i);
  }

  const totalOf = (type: ImportRow["type"]) =>
    Math.round(
      inMonth.reduce((n, i) => {
        const r = effective(matches[i], items[i]);
        return r.type === type && actionOf(matches[i], items[i]) === "add" ? n + r.amount : n;
      }, 0)
    );
  const selected = picked(inMonth);
  const remaining = months.filter((m) => !done.includes(m));

  const options = [...categories];
  for (const extra of [UNCATEGORIZED, ...inMonth.map((i) => effective(matches[i], items[i]).category)]) {
    if (!options.some((c) => c.toLowerCase() === extra.toLowerCase())) options.push(extra);
  }
  const optionFor = (name: string) => options.find((c) => c.toLowerCase() === name.toLowerCase()) ?? name;

  const chip = (value: Filter, label: string) => {
    const n = inMonth.filter((i) => passes(i, value)).length;
    if (!n && value !== "all" && filter !== value) return null;
    return (
      <button
        key={value}
        type="button"
        onClick={() => {
          setFilter(value);
          setPage(0);
        }}
        className={cn(
          "rounded-full border px-3 py-1 text-xs font-medium",
          filter === value ? "border-primary bg-primary text-primary-foreground" : "border-border/60 hover:bg-muted"
        )}
      >
        {label} {count(n)}
      </button>
    );
  };

  const titleOf = (i: number) => displayTitle(fileRows[i].description, fileRows[i].counterparty);

  /** Changes one row, then offers the same change to the rows named like it. */
  const editRow = (i: number, edit: Pick<RowEdit, "description" | "category">) => {
    // Changing this row again (say a rename, then its category) adds to the same offer.
    const earlier = offer?.row === i ? offer : null;
    const title = earlier?.title ?? titleOf(i);
    const others =
      earlier?.others ?? toImport.filter((j) => j !== i && titleKey(titleOf(j)) === titleKey(title));
    change([i], () => ({ edit }));
    setOffer(others.length ? { row: i, title, others, edit: { ...earlier?.edit, ...edit } } : null);
  };

  const row = (i: number) => {
    const match = matches[i];
    const item = items[i];
    const r = effective(match, item);
    const action = actionOf(match, item);
    const included = action !== "skip";
    const hint = match.status === "new" ? null : HINT[match.status];
    const unset = r.category === UNCATEGORIZED;
    // The name, when the description is only bank text.
    const title = displayTitle(r.description, r.counterparty);
    const named = title !== r.description;
    const expanded = open === i;
    const twins = expanded ? toImport.filter((j) => j !== i && recurringKey(fileRows[j]) === recurringKey(r)) : [];
    const unmarked = twins.filter((j) => !fileRows[j].isRecurring);

    return (
      <li key={i} className={cn("rounded-2xl px-2 py-1.5", expanded && "bg-muted/60")}>
        <div className="flex items-center gap-2.5">
          <input
            type="checkbox"
            className="h-4 w-4 shrink-0 accent-primary"
            aria-label={`Include ${r.description}`}
            checked={included}
            onChange={(e) => change([i], () => ({ action: e.target.checked ? "add" : "skip" }))}
          />
          <div className={cn("min-w-0 flex-1", !included && "opacity-60")}>
            <input
              key={title}
              aria-label="Description"
              title="Click to edit"
              defaultValue={title}
              maxLength={120}
              className="w-full cursor-text truncate border-0 bg-transparent p-0 text-sm font-medium outline-none"
              onKeyDown={(e) => {
                if (e.key === "Escape") e.currentTarget.value = title;
                if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
              }}
              onBlur={(e) => {
                const description = e.target.value.trim();
                if (!description) e.target.value = title;
                else if (description !== title) editRow(i, { description });
              }}
            />
            {named && <p className="truncate text-[11px] text-muted-foreground">{r.description}</p>}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <Select value={optionFor(r.category)} onValueChange={(category) => editRow(i, { category })}>
                <SelectTrigger
                  size="sm"
                  aria-label={`Category for ${r.description}`}
                  className={cn(
                    "w-fit max-w-44 data-[size=sm]:h-6 gap-1 rounded-full px-2 text-xs",
                    unset && "border-dashed border-muted-foreground/70"
                  )}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {options.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!named && r.counterparty && <span className="max-w-48 truncate">{r.counterparty}</span>}
              {r.isRecurring && (
                <span className="inline-flex items-center gap-1 text-primary">
                  <Repeat className="h-3 w-3" /> Recurring
                </span>
              )}
              {hint && (
                <span className={cn("truncate", hint.className)}>
                  {hint.label}
                  {match.match &&
                    ` · you have ${format(match.match.date, { day: "numeric", month: "short" })} ${match.match.description}`}
                </span>
              )}
              {action === "owed" && <span className="text-primary">Money Owed · {item.who || who || "who?"}</span>}
              {action === "redate" && <span className="text-primary">Will move your entry to this date</span>}
            </div>
          </div>
          <div className={cn("shrink-0 text-right", !included && "opacity-60")}>
            <p className={cn("font-mono text-sm font-semibold", TYPE[r.type].amount)}>
              {TYPE[r.type].sign}
              {formatINR(r.amount)}
            </p>
            <p className={cn("text-[11px]", TYPE[r.type].amount)}>{TYPE[r.type].label}</p>
          </div>
          <button
            type="button"
            aria-label={`More for ${r.description}`}
            aria-expanded={expanded}
            onClick={() => setOpen(expanded ? null : i)}
            className="shrink-0 rounded-full p-1.5 text-muted-foreground hover:bg-muted"
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", expanded && "rotate-180")} />
          </button>
        </div>

        {offer?.row === i && (
          <div role="status" className="mt-1.5 ml-6 flex flex-wrap items-center gap-2 rounded-2xl bg-primary/10 px-3 py-2 text-xs">
            <span className="min-w-0 break-words">
              {count(offer.others.length)} more {offer.others.length === 1 ? "row is" : "rows are"} “{offer.title}”. Give{" "}
              {offer.others.length === 1 ? "it" : "them"} the same
              {offer.edit.description && offer.edit.category ? " name and category" : offer.edit.category ? " category" : " name"}?
            </span>
            <Button
              size="sm"
              className="h-7"
              onClick={() => {
                change(offer.others, () => ({ edit: offer.edit }));
                setOffer(null);
              }}
            >
              Apply to all
            </Button>
            <Button size="sm" variant="ghost" className="h-7" onClick={() => setOffer(null)}>
              Only this one
            </Button>
          </div>
        )}

        {expanded && (
          <div className="grid gap-2 py-2 pl-6 sm:grid-cols-3">
            <label className="text-xs text-muted-foreground">
              Date
              <Input
                type="date"
                className="mt-1 h-8"
                defaultValue={r.date}
                onBlur={(e) => {
                  const date = e.target.value;
                  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                  if (date && date <= today) change([i], () => ({ edit: { date } }));
                  else e.target.value = r.date;
                }}
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Amount
              <Input
                type="number"
                min="0"
                step="0.01"
                className="mt-1 h-8"
                defaultValue={r.amount}
                onBlur={(e) => {
                  const amount = Math.round(Number(e.target.value) * 100) / 100;
                  if (amount > 0) change([i], () => ({ edit: { amount } }));
                  else e.target.value = String(r.amount);
                }}
              />
            </label>
            <label className="text-xs text-muted-foreground">
              What to do
              <Select value={action} onValueChange={(v) => change([i], () => ({ action: v as Action, who: who.trim() || item.who }))}>
                <SelectTrigger size="sm" className="mt-1 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="add">{match.status === "new" ? "Add" : "Add as new"}</SelectItem>
                  <SelectItem value="skip">{match.status === "moved" ? "Keep mine" : "Leave out"}</SelectItem>
                  {match.status === "moved" && <SelectItem value="redate">Use file&apos;s date</SelectItem>}
                  <SelectItem value="owed">Money Owed</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <div className="flex flex-wrap items-center gap-2 text-xs sm:col-span-3">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-primary"
                  checked={r.isRecurring}
                  onChange={(e) => setRecurring([i], e.target.checked)}
                />
                Recurring payment
              </label>
              {r.isRecurring && unmarked.length > 0 && (
                <Button size="sm" variant="outline" onClick={() => setRecurring(unmarked, true)}>
                  Also mark {count(unmarked.length)} more with {formatINR(r.amount)} to the same name
                </Button>
              )}
            </div>
            {action === "owed" && (
              <label className="text-xs text-muted-foreground">
                Who is it with?
                <Input
                  className="mt-1 h-8"
                  defaultValue={item.who || who}
                  onBlur={(e) => change([i], () => ({ who: e.target.value.trim() }))}
                />
              </label>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && (stage === "review" || stage === "idle") && (
        <p role="status" className="flex items-center gap-2 rounded-2xl bg-primary/10 px-4 py-3 text-sm text-primary">
          <Check className="h-4 w-4 shrink-0" /> {notice}
        </p>
      )}
      {(busy || stage === "loading") && (
        <p role="status" className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> {busy ?? "Opening your saved file…"}
        </p>
      )}
      <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={pickFile} />

      {stage === "idle" && !busy && (
        <Card className="translucent-surface border-0">
          <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
            <FileUp className="h-8 w-8 text-primary" />
            <p className="max-w-md text-sm text-muted-foreground">
              Fill in our sample file, then upload it. Date, amount and description are required.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => input.current?.click()} className="gap-2">
                <FileUp className="h-4 w-4" /> Upload Excel or CSV
              </Button>
              <Button variant="outline" className="gap-2" onClick={downloadTemplate}>
                <Download className="h-4 w-4" /> Excel sample
              </Button>
              <Button variant="ghost" asChild className="gap-2">
                <a href="/sample-transactions.csv" download>
                  <Download className="h-4 w-4" /> CSV sample
                </a>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {stage === "running" && (
        <Card className="translucent-surface border-0">
          <CardContent className="space-y-3" role="status">
            <p className="text-sm font-medium">
              Importing {progress.label} · {count(progress.done)} of {count(progress.total)} · {timeLeft(progress)}
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground">Keep this page open until it finishes.</p>
          </CardContent>
        </Card>
      )}

      {stage === "review" && draft && (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 truncate text-sm text-muted-foreground">
              {draft.fileName} · {done.filter((m) => months.includes(m)).length} of {months.length} months done
            </p>
            <div className="flex shrink-0 gap-1">
              {remaining.length > 0 && (
                <Button size="sm" variant="ghost" className="gap-1.5" onClick={complete} disabled={!!busy}>
                  <Check className="h-4 w-4" /> Mark complete
                </Button>
              )}
              <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => input.current?.click()} disabled={!!busy}>
                <FileUp className="h-4 w-4" /> New file
              </Button>
              <Button size="sm" variant="ghost" aria-label="Remove this file" onClick={discard} disabled={!!busy}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            {months.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={m === month}
                onClick={() => {
                  setMonth(m);
                  setFilter("all");
                  setSearch("");
                  setPage(0);
                  setOpen(null);
                  setOffer(null);
                  setNotice(null);
                }}
                className={cn(
                  "shrink-0 rounded-2xl border bg-card px-3 py-2 text-left",
                  m === month ? "border-primary ring-1 ring-primary" : "border-border/60 hover:bg-muted"
                )}
              >
                <span className="block text-sm font-medium">{monthName(m, "short")}</span>
                <span className={cn("block text-xs", done.includes(m) ? "text-primary" : "text-muted-foreground")}>
                  {done.includes(m) ? "✓ Imported" : `${count(picked(indexesOf(m)))} to add`}
                </span>
              </button>
            ))}
          </div>

          {draft.errors.length > 0 && (
            <details className="rounded-2xl bg-destructive/10 px-4 py-2 text-sm text-destructive">
              <summary className="cursor-pointer">Rows with errors, which can&apos;t be added: {count(draft.errors.length)}</summary>
              <ul className="mt-2 space-y-1">
                {draft.errors.slice(0, 50).map((e) => (
                  <li key={e.line}>
                    Line {e.line}: {e.error}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {monthly.length > 0 && (
            <details className="rounded-2xl border border-border/60 bg-card px-4 py-2 text-sm">
              <summary className="cursor-pointer font-medium">
                <Repeat className="mr-2 inline h-4 w-4 text-primary" />
                Looks like monthly payments: {count(monthly.length)}
              </summary>
              <p className="mt-2 text-xs text-muted-foreground">
                Same name and amount, once a month, in three or more months.
              </p>
              <ul className="mt-1 divide-y divide-border/50">
                {monthly.map((g) => {
                  const pending = g.indexes.filter((i) => !done.includes(monthOf(matches[i])));
                  const marked = pending.length > 0 && pending.every((i) => fileRows[i].isRecurring);
                  return (
                    <li key={g.key} className="flex items-center justify-between gap-3 py-2">
                      <span className="min-w-0">
                        <span className="block truncate">{g.payee}</span>
                        <span className="text-xs text-muted-foreground">
                          {formatINR(g.amount)} · {g.months} months
                        </span>
                      </span>
                      {pending.length > 0 && (
                        <Button
                          size="sm"
                          variant={marked ? "ghost" : "outline"}
                          className="shrink-0 gap-1.5"
                          onClick={() => setRecurring(pending, !marked)}
                        >
                          {marked && <Check className="h-4 w-4" />}
                          {marked ? "Recurring" : "Mark recurring"}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}

          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl">{monthName(month)}</h2>
            <p className="text-sm text-muted-foreground">
              Adding{" "}
              <span className={cn("font-mono", TYPE.expense.amount)}>{formatINR(totalOf("expense"))}</span> expense ·{" "}
              <span className={cn("font-mono", TYPE.income.amount)}>{formatINR(totalOf("income"))}</span> income
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {chip("all", "All")}
            {chip("uncategorized", UNCATEGORIZED)}
            {chip("check", HINT.check.label)}
            {chip("moved", "Other date")}
            {chip("duplicate", HINT.duplicate.label)}
            {chip("excluded", HINT.excluded.label)}
          </div>

          <div className="relative">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Search name, category or amount"
              aria-label="Search rows"
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">{count(shown.length)} shown:</span>
            <Button size="sm" variant="outline" onClick={() => change(shown, () => ({ action: "add" }))}>
              Select all
            </Button>
            <Button size="sm" variant="outline" onClick={() => change(shown, () => ({ action: "skip" }))}>
              Select none
            </Button>
            <Select value="" onValueChange={(category) => change(shown, () => ({ edit: { category } }))}>
              <SelectTrigger size="sm" className="w-36">
                <SelectValue placeholder="Set category" />
              </SelectTrigger>
              <SelectContent>
                {options.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              value={who}
              onChange={(e) => setWho(e.target.value)}
              placeholder="Friend's name"
              aria-label="Friend's name"
              className="h-8 w-32"
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (!who.trim()) return setError("Type the friend's name first.");
                setError(null);
                change(shown, () => ({ action: "owed", who: who.trim() }));
              }}
            >
              Money Owed
            </Button>
          </div>

          <Card className="translucent-surface border-0 py-2">
            <CardContent className="px-2">
              {days.map((d) => (
                <section key={d.date}>
                  <h3 className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                    {format(d.date, { weekday: "short", day: "numeric", month: "short" })}
                  </h3>
                  <ul>{d.rows.map(row)}</ul>
                </section>
              ))}
              {!visible.length && <p className="py-6 text-center text-sm text-muted-foreground">No rows here.</p>}
            </CardContent>
          </Card>

          {pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm">
              <Button size="sm" variant="outline" disabled={!current} onClick={() => setPage(current - 1)}>
                Previous
              </Button>
              <span className="text-muted-foreground">
                {current + 1} of {pages}
              </span>
              <Button size="sm" variant="outline" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
                Next
              </Button>
            </div>
          )}

          <div className="sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-2 rounded-3xl border border-border/60 bg-card p-3 shadow-(--card-shadow) md:bottom-4">
            {!remaining.length ? (
              <p className="flex items-center gap-2 pl-1 text-sm text-primary">
                <Check className="h-4 w-4 shrink-0" /> All months imported
              </p>
            ) : remaining.length > 1 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (confirm(`Import all ${remaining.length} remaining months with the current ticks?`)) tryImport(remaining);
                }}
              >
                Import all {remaining.length} months
              </Button>
            ) : (
              <span />
            )}
            <div className="ml-auto flex gap-2">
              {/* With everything imported, finishing is the next step; rows ticked since can still go in. */}
              {(remaining.length > 0 || selected > 0) && (
                <Button
                  variant={remaining.length ? "default" : "outline"}
                  onClick={() => tryImport([month])}
                  disabled={!!busy || (done.includes(month) && !selected)}
                >
                  {selected ? `Import ${monthName(month, "short")} (${count(selected)})` : done.includes(month) ? "Imported" : "Mark month done"}
                </Button>
              )}
              {!remaining.length && (
                <Button onClick={complete} disabled={!!busy}>
                  Mark import complete
                </Button>
              )}
            </div>
          </div>
        </>
      )}

      {batches.length > 0 && (stage === "idle" || stage === "review") && (
        <Card className="translucent-surface border-0">
          <CardContent className="space-y-1">
            <h2 className="text-base font-medium">Recent imports</h2>
            <div className="divide-y divide-border/50">
              {batches.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{b.fileName}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(b.createdAt).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        timeZone: "Asia/Kolkata",
                      })}{" "}
                      · {count(b.added)} added
                      {b.owed > 0 && ` · ${count(b.owed)} owed`}
                      {b.redated > 0 && ` · dates changed: ${count(b.redated)}`}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {b.from && (
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/dashboard/transactions?from=${b.from}&to=${b.to}&batch=${b.id}`}>View</Link>
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="gap-2" disabled={!!busy} onClick={() => undo(b)}>
                      <Undo2 className="h-4 w-4" /> Undo
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
