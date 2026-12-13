"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, FileUp, Loader2, Search, Undo2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  finishImport,
  getImportContext,
  importExcluded,
  importOwed,
  importRedate,
  importRows,
  startImport,
  undoImport,
} from "@/app/actions/data";
import type { BatchSummary, ContextPage, RowItem } from "@/lib/data/bulk-import";
import { parseCsv, recordsToRows } from "@/lib/data/csv";
import {
  IMPORT_HEADER,
  matchImport,
  parseImportRow,
  REQUIRED_HEADER,
  type ImportRow,
  type MatchedRow,
  type MatchStatus,
} from "@/lib/data/import-rows";
import { buildTemplate, excelDate, readXlsx } from "@/lib/data/xlsx";
import { formatINR } from "@/lib/finance";

/** Rows per request while saving. */
const CHUNK = 1000;
const PAGE_SIZE = 50;
const MAX_FILE_BYTES = 30_000_000;

type Action = "add" | "skip" | "owed" | "redate";
interface Choice {
  action?: Action;
  who?: string;
  category?: string;
}
type Filter = "all" | MatchStatus;
type Sort = "file" | "date" | "amount" | "description";

interface Loaded {
  fileName: string;
  rows: MatchedRow[];
  errors: { line: number; error: string }[];
}
interface Saved {
  added: number;
  owed: number;
  redated: number;
  from?: string;
  to?: string;
}

const STATUS: Record<MatchStatus, { label: string; className: string }> = {
  new: { label: "New", className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  check: { label: "Needs check", className: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  moved: { label: "Date differs", className: "bg-sky-500/10 text-sky-700 dark:text-sky-400" },
  duplicate: { label: "Already added", className: "bg-muted text-muted-foreground" },
  excluded: { label: "Left out before", className: "bg-muted text-muted-foreground" },
};

const SAMPLE_ROWS = [
  ["2026-11-01", "income", "65000", "Salary", "November salary", "cash", "Acme Ltd", "", "no"],
  ["2026-11-02", "expense", "18000", "Rent", "House rent", "cash", "Landlord", "", "yes"],
  ["2026-11-03", "expense", "20", "Food", "Chai", "cash", "", "", "no"],
  ["2026-11-05", "expense", "1450.50", "Shopping", "School shoes", "credit_card", "Bata", "kids;school", "no"],
];

const defaultAction = (m: MatchedRow): Action => (m.status === "new" ? "add" : "skip");

const shortDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });

const count = (n: number) => n.toLocaleString("en-IN");

function timeLeft(progress: { done: number; total: number; started: number; now: number }) {
  if (!progress.done) return "estimating time…";
  const seconds = ((progress.now - progress.started) / progress.done) * (progress.total - progress.done) / 1000;
  return seconds < 60 ? "less than a minute left" : `about ${Math.ceil(seconds / 60)} min left`;
}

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
  const errors: Loaded["errors"] = [];
  for (const raw of table.rows) {
    const parsed = parseImportRow(raw, today);
    if ("error" in parsed) errors.push(parsed);
    else valid.push(parsed);
  }
  return { valid, errors };
}

/** Matches the file's rows against what the account already has. */
async function matchAgainstAccount(valid: ImportRow[]) {
  if (!valid.length) return [];
  let from = valid[0].date;
  let to = from;
  for (const r of valid) {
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
    const res = await getImportContext(shift(from, -3), shift(to, 3), cursor ?? undefined);
    if (!res.success) throw new Error(res.error);
    for (const e of res.data.entries) entries.push(e);
    for (const k of res.data.takenKeys) takenKeys.add(k);
    for (const k of res.data.remembered) remembered.add(k);
    cursor = res.data.next;
  } while (cursor);

  return matchImport(valid, entries, takenKeys, remembered);
}

export function ImportPanel({ categories, batches }: { categories: string[]; batches: BatchSummary[] }) {
  const input = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<"idle" | "reading" | "ready" | "review" | "running" | "done">("idle");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const [done, setDone] = useState<Set<number>>(new Set());
  const [saved, setSaved] = useState<Saved>({ added: 0, owed: 0, redated: 0 });
  const [batchId, setBatchId] = useState<string | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0, started: 0, now: 0 });
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter | "error">("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("file");
  const [page, setPage] = useState(0);
  const [who, setWho] = useState("");
  const [undoing, setUndoing] = useState<string | null>(null);

  // Closing the tab half way would leave the file partly saved.
  useEffect(() => {
    if (stage !== "running") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [stage]);

  const reset = () => {
    setStage("idle");
    setLoaded(null);
    setChoices({});
    setDone(new Set());
    setSaved({ added: 0, owed: 0, redated: 0 });
    setBatchId(null);
    setError(null);
    setFilter("all");
    setSearch("");
    setPage(0);
    setWho("");
  };

  const pickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the same file can be picked again
    if (!file) return;
    reset();
    setStage("reading");
    try {
      const { valid, errors } = await readRows(file);
      const rows = await matchAgainstAccount(valid);
      setLoaded({ fileName: file.name, rows, errors });
      setStage("ready");
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Could not read that file.");
      setStage("idle");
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

  const rows = loaded?.rows ?? [];
  const actionOf = (i: number) => choices[i]?.action ?? defaultAction(rows[i]);

  /** Saves the chosen rows in batches. `reviewed` remembers what was left out. */
  const save = async (reviewed: boolean) => {
    if (!loaded) return;
    const adds: { i: number; item: RowItem }[] = [];
    const owed = new Map<string, { i: number; item: RowItem }[]>();
    const redates: { i: number; change: { id: string; date: string; key: string } }[] = [];
    const excluded: { i: number; key: string }[] = [];

    for (let i = 0; i < rows.length; i++) {
      if (done.has(i)) continue;
      const m = rows[i];
      const action = actionOf(i);
      const category = choices[i]?.category;
      const item = { row: category ? { ...m.row, category } : m.row, key: m.key };
      if (action === "add") adds.push({ i, item });
      else if (action === "owed") {
        const name = (choices[i]?.who || who).trim();
        if (!name) {
          setError("Enter who the money is with, in the box above the list.");
          return;
        }
        const group = owed.get(name);
        if (group) group.push({ i, item });
        else owed.set(name, [{ i, item }]);
      } else if (action === "redate" && m.match) {
        redates.push({ i, change: { id: m.match.id, date: m.row.date, key: m.identity } });
      } else if (reviewed && m.status === "new") excluded.push({ i, key: m.identity });
    }

    type Result = { success: true; data?: unknown } | { success: false; error: string };
    const jobs: { indexes: number[]; run: (batch: string) => Promise<Result> }[] = [];
    const queue = <T extends { i: number }>(list: T[], run: (batch: string, part: T[]) => Promise<Result>) => {
      for (let at = 0; at < list.length; at += CHUNK) {
        const part = list.slice(at, at + CHUNK);
        jobs.push({ indexes: part.map((p) => p.i), run: (batch) => run(batch, part) });
      }
    };
    const totals: Saved = { ...saved };
    queue(adds, async (batch, part) => {
      const res = await importRows(batch, part.map((p) => p.item));
      if (res.success) {
        totals.added += res.data.added;
        for (const { item } of part) {
          if (!totals.from || item.row.date < totals.from) totals.from = item.row.date;
          if (!totals.to || item.row.date > totals.to) totals.to = item.row.date;
        }
      }
      return res;
    });
    for (const [name, list] of owed) {
      queue(list, async (batch, part) => {
        const res = await importOwed(batch, name, part.map((p) => p.item));
        if (res.success) totals.owed += res.data.added;
        return res;
      });
    }
    queue(redates, async (batch, part) => {
      const res = await importRedate(batch, part.map((p) => p.change));
      if (res.success) totals.redated += res.data.changed;
      return res;
    });
    queue(excluded, async (batch, part) => {
      const res = await importExcluded(batch, part.map((p) => p.key));
      return res.success ? { success: true } : res;
    });

    if (!jobs.length) {
      setStage("done");
      return;
    }

    const total = jobs.reduce((n, j) => n + j.indexes.length, 0);
    const started = Date.now();
    setError(null);
    setProgress({ done: 0, total, started, now: started });
    setStage("running");

    const finished = new Set(done);
    try {
      let batch = batchId;
      if (!batch) {
        const res = await startImport(loaded.fileName);
        if (!res.success) throw new Error(res.error);
        batch = res.data;
        setBatchId(batch);
      }
      let count = 0;
      for (const job of jobs) {
        const res = await job.run(batch);
        if (!res.success) throw new Error(res.error);
        for (const i of job.indexes) finished.add(i);
        count += job.indexes.length;
        setProgress({ done: count, total, started, now: Date.now() });
      }
      setStage("done");
    } catch (err) {
      const reason = err instanceof Error && err.message ? err.message : "The connection dropped.";
      setError(`${reason} Some rows may not be saved. Press Import again: saved rows are skipped.`);
      setStage("review");
    } finally {
      setDone(finished);
      setSaved(totals);
      await finishImport().catch(() => {});
    }
  };

  const undo = async (b: BatchSummary) => {
    if (!confirm(`Undo "${b.fileName}"? This removes what it added, including any you edited since.`)) return;
    setUndoing(b.id);
    setError(null);
    try {
      const res = await undoImport(b.id);
      if (!res.success) setError(res.error);
      else if (b.id === batchId) reset();
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setUndoing(null);
    }
  };

  /* ── Review list ──────────────────────────────────────────────── */

  const pending = rows.map((m, i) => ({ m, i })).filter(({ i }) => !done.has(i));
  const tally = (status: MatchStatus) => pending.filter(({ m }) => m.status === status).length;

  const term = search.trim().toLowerCase();
  const shown = pending.filter(
    ({ m, i }) =>
      (filter === "all" || m.status === filter) &&
      (!term ||
        `${m.row.description} ${m.row.counterparty} ${choices[i]?.category ?? m.row.category} ${m.row.amount}`
          .toLowerCase()
          .includes(term))
  );
  if (sort !== "file") {
    shown.sort((a, b) =>
      sort === "amount"
        ? b.m.row.amount - a.m.row.amount
        : sort === "date"
          ? a.m.row.date.localeCompare(b.m.row.date)
          : a.m.row.description.localeCompare(b.m.row.description)
    );
  }
  const pages = Math.max(1, Math.ceil((filter === "error" ? loaded?.errors.length ?? 0 : shown.length) / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = shown.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  const setChoice = (i: number, patch: Choice) => setChoices((c) => ({ ...c, [i]: { ...c[i], ...patch } }));
  const setShown = (action: Action) => {
    if (action === "owed" && !who.trim()) {
      setError("Enter who the money is with first.");
      return;
    }
    setError(null);
    setChoices((c) => {
      const next = { ...c };
      for (const { i } of shown) next[i] = { ...next[i], action, ...(action === "owed" ? { who: who.trim() } : {}) };
      return next;
    });
  };

  const planned = (action: Action) => pending.filter(({ i }) => actionOf(i) === action).length;
  const allCategories = (row: ImportRow) =>
    categories.some((c) => c.toLowerCase() === row.category.toLowerCase()) ? categories : [...categories, row.category];

  const batchLink = batchId && saved.from && saved.to && (
    <Button asChild variant="outline">
      <Link href={`/dashboard/transactions?from=${saved.from}&to=${saved.to}&batch=${batchId}`}>View and edit them</Link>
    </Button>
  );

  const chip = (value: Filter | "error", label: string, n: number) =>
    (n > 0 || value === "all") && (
      <button
        key={value}
        type="button"
        onClick={() => {
          setFilter(value);
          setPage(0);
        }}
        className={`rounded-full border px-3 py-1 text-xs font-medium ${
          filter === value ? "border-primary bg-primary text-primary-foreground" : "border-border/60 hover:bg-muted"
        }`}
      >
        {label} {count(n)}
      </button>
    );

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {(stage === "idle" || stage === "reading") && (
        <Card className="translucent-surface border-0">
          <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
            <FileUp className="h-8 w-8 text-primary" />
            <p className="max-w-md text-sm text-muted-foreground">
              Fill in our sample file, then upload it. Date, amount and description are required.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => input.current?.click()} disabled={stage === "reading"} className="gap-2">
                {stage === "reading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
                {stage === "reading" ? "Reading your file…" : "Upload Excel or CSV"}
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
      <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={pickFile} />

      {stage === "ready" && loaded && (
        <Card className="translucent-surface border-0">
          <CardContent className="space-y-4">
            <div>
              <p className="text-sm text-muted-foreground">
                {loaded.fileName} · {count(rows.length + loaded.errors.length)} rows
              </p>
              <p className="mt-1 text-2xl">{count(tally("new"))} new to add</p>
            </div>
            <ul className="space-y-1 text-sm text-muted-foreground">
              <li>{count(tally("duplicate"))} already added</li>
              <li>{count(tally("moved"))} already added on a nearby date</li>
              <li>{count(tally("check"))} need your check</li>
              {tally("excluded") > 0 && <li>{count(tally("excluded"))} left out last time</li>}
              {loaded.errors.length > 0 && (
                <li className="text-destructive">{count(loaded.errors.length)} with errors, which can&apos;t be added</li>
              )}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setStage("review")}>Review first</Button>
              <Button variant="outline" onClick={() => save(false)} disabled={!tally("new")}>
                Add {count(tally("new"))} automatically
              </Button>
              <Button variant="ghost" onClick={reset}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {stage === "running" && (
        <Card className="translucent-surface border-0">
          <CardContent className="space-y-3" role="status">
            <p className="text-sm font-medium">
              Saving {count(progress.done)} of {count(progress.total)} · {timeLeft(progress)}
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

      {stage === "done" && (
        <Card className="translucent-surface border-0">
          <CardContent className="space-y-3">
            <p className="text-2xl">Added {count(saved.added)} transactions</p>
            <ul className="space-y-1 text-sm text-muted-foreground">
              {saved.owed > 0 && <li>{count(saved.owed)} moved to Money Owed</li>}
              {saved.redated > 0 && <li>{count(saved.redated)} dates updated</li>}
              {tally("check") > 0 && <li>{count(tally("check"))} need your check and are not added yet</li>}
              {tally("moved") > 0 && <li>{count(tally("moved"))} kept on your own date</li>}
            </ul>
            <div className="flex flex-wrap gap-2">
              {tally("check") + tally("moved") > 0 && (
                <Button
                  onClick={() => {
                    setFilter(tally("check") ? "check" : "moved");
                    setStage("review");
                  }}
                >
                  Review {count(tally("check") + tally("moved"))}
                </Button>
              )}
              {batchLink}
              <Button variant="ghost" onClick={reset}>
                Upload another
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {stage === "review" && loaded && (
        <>
          <div className="flex flex-wrap gap-2">
            {chip("all", "All", pending.length)}
            {(Object.keys(STATUS) as MatchStatus[]).map((s) => chip(s, STATUS[s].label, tally(s)))}
            {chip("error", "Errors", loaded.errors.length)}
          </div>

          {filter !== "error" && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <div className="relative flex-1">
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
                <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
                  <SelectTrigger className="w-36" aria-label="Sort rows">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="file">File order</SelectItem>
                    <SelectItem value="date">Date</SelectItem>
                    <SelectItem value="amount">Amount</SelectItem>
                    <SelectItem value="description">Description</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">All {count(shown.length)} shown:</span>
                <Button size="sm" variant="outline" onClick={() => setShown("add")}>
                  Add
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShown("skip")}>
                  Leave out
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShown("owed")}>
                  Money Owed
                </Button>
                <Input
                  value={who}
                  onChange={(e) => setWho(e.target.value)}
                  placeholder="Owed by / to (name)"
                  aria-label="Who the money is with"
                  className="h-8 w-44"
                />
              </div>
            </div>
          )}

          <Card className="translucent-surface border-0 py-0">
            <CardContent className="divide-y divide-border/50 px-4">
              {filter === "error"
                ? loaded.errors.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map((e) => (
                    <p key={e.line} className="py-3 text-sm">
                      <span className="text-muted-foreground">Line {e.line}:</span> {e.error}
                    </p>
                  ))
                : visible.map(({ m, i }) => {
                    const action = actionOf(i);
                    return (
                      <div
                        key={i}
                        className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 py-3 sm:grid-cols-[1fr_auto_9rem_9rem]"
                      >
                        <div className={`min-w-0 ${action === "skip" ? "opacity-60" : ""}`}>
                          <p className="truncate text-sm font-medium">{m.row.description}</p>
                          <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                            {shortDate(m.row.date)}
                            <span className={`rounded-full px-2 py-0.5 ${STATUS[m.status].className}`}>
                              {STATUS[m.status].label}
                            </span>
                            {m.match && (
                              <span className="truncate">
                                You have: {shortDate(m.match.date)} · {m.match.description || "no description"}
                              </span>
                            )}
                            {action === "owed" && <span>With {choices[i]?.who || who || "?"}</span>}
                          </p>
                        </div>
                        <p className="text-right font-mono text-sm">
                          {m.row.type === "income" ? "+" : ""}
                          {formatINR(m.row.amount)}
                        </p>
                        <Select
                          value={choices[i]?.category ?? m.row.category}
                          onValueChange={(category) => setChoice(i, { category })}
                        >
                          <SelectTrigger size="sm" className="w-full" aria-label={`Category for ${m.row.description}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {allCategories(m.row).map((c) => (
                              <SelectItem key={c} value={c}>
                                {c}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Select
                          value={action}
                          onValueChange={(v) =>
                            setChoice(i, { action: v as Action, ...(v === "owed" ? { who: who.trim() } : {}) })
                          }
                        >
                          <SelectTrigger size="sm" className="w-full" aria-label={`What to do with ${m.row.description}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="add">{m.status === "new" ? "Add" : "Add as new"}</SelectItem>
                            <SelectItem value="skip">{m.status === "moved" ? "Keep mine" : "Leave out"}</SelectItem>
                            {m.status === "moved" && <SelectItem value="redate">Use file&apos;s date</SelectItem>}
                            <SelectItem value="owed">Money Owed</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    );
                  })}
              {filter !== "error" && !visible.length && (
                <p className="py-6 text-center text-sm text-muted-foreground">No rows here.</p>
              )}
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

          <div className="sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-border/60 bg-card p-4 shadow-(--card-shadow) md:bottom-4">
            <p className="text-sm">
              <b>{count(planned("add"))}</b> to add
              {planned("owed") > 0 && ` · ${count(planned("owed"))} to Money Owed`}
              {planned("redate") > 0 && ` · ${count(planned("redate"))} dates to update`}
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={reset}>
                Cancel
              </Button>
              <Button onClick={() => save(true)} disabled={!pending.length}>
                Import
              </Button>
            </div>
          </div>
        </>
      )}

      {batches.length > 0 && stage !== "review" && stage !== "running" && (
        <Card className="translucent-surface border-0">
          <CardContent className="space-y-1">
            <h2 className="text-base font-medium">Recent uploads</h2>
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
                    <Button size="sm" variant="ghost" className="gap-2" disabled={!!undoing} onClick={() => undo(b)}>
                      {undoing === b.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}
                      Undo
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
