"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Database, Download, FileUp, History, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SortHeader, useSort } from "@/components/ui/sort-header";
import { previewRestore, runRestore } from "@/app/actions/data";
import type { RestoreSummary } from "@/lib/data/backup";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const FAILED = "Could not reach the server. Please try again.";

export function DataSettings() {
  const restoreInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"restore" | "commit" | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [restore, setRestore] = useState<{ csv: string; summary: RestoreSummary } | null>(null);
  /** Runs one server call with the spinner and error handling around it. */
  const guard = async (kind: NonNullable<typeof busy>, work: () => Promise<void>) => {
    setBusy(kind);
    setStatus(null);
    try {
      await work();
    } catch {
      setStatus({ ok: false, msg: FAILED });
    } finally {
      setBusy(null);
    }
  };

  const pickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the same file can be picked again
    if (!file) return;
    await guard("restore", async () => {
      if (file.size > 4_000_000) {
        setStatus({ ok: false, msg: "The file is too large (4 MB at most)." });
        return;
      }
      const csv = await file.text();
      const res = await previewRestore(csv);
      if (res.success) setRestore({ csv, summary: res.data });
      else setStatus({ ok: false, msg: res.error });
    });
  };

  const confirmRestore = () =>
    guard("commit", async () => {
      const res = await runRestore(restore!.csv);
      setRestore(null);
      if (!res.success) return setStatus({ ok: false, msg: res.error });
      const s = res.data;
      const added = s.transactions.added + s.categories.added + s.accounts.added + s.loans.added + s.ledger.added + s.bills.added + s.notes.added;
      setStatus({ ok: true, msg: `Restored ${plural(added, "record")}.` });
    });

  const restoreRows = restore
    ? ([
        ["Transactions", restore.summary.transactions],
        ["Categories", restore.summary.categories],
        ["Accounts", restore.summary.accounts],
        ["Loans", restore.summary.loans],
        ["Money owed", restore.summary.ledger],
        ["Bills", restore.summary.bills],
        ["AI notes", restore.summary.notes],
      ] as const)
    : [];
  const restoreSort = useSort([...restoreRows], {
    record: ([label]) => label,
    added: ([, t]) => t.added,
    skipped: ([, t]) => t.skipped,
    invalid: ([, t]) => t.invalid,
  });
  const restoreAdds = restoreRows.reduce((n, [, t]) => n + t.added, 0) + (restore?.summary.settings.length ?? 0);

  const row = (title: string, hint: string, action: React.ReactNode) => (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div>
        <Label className="text-sm font-medium">{title}</Label>
        <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>
      </div>
      <div className="flex flex-wrap gap-2 shrink-0">{action}</div>
    </div>
  );

  const spinnerOr = (on: boolean, icon: React.ReactNode) =>
    on ? <Loader2 className="h-4 w-4 animate-spin" /> : icon;

  return (
    <Card className="translucent-surface border-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Database className="h-4 w-4 text-primary" /> Your data
        </CardTitle>
        <CardDescription>Back up and restore with CSV files, or add many transactions at once.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {row(
          "Backup",
          "Transactions, categories, accounts, loans, dues and budget settings in one file.",
          <Button variant="outline" size="sm" className="gap-2" asChild>
            <a href="/api/data/backup" download>
              <Download className="h-4 w-4" /> Download backup
            </a>
          </Button>
        )}

        <div className="border-t border-border/40" />

        {row(
          "Restore",
          "Adds back whatever is missing from a backup file. Nothing is overwritten or deleted.",
          <Button variant="outline" size="sm" className="gap-2" disabled={!!busy} onClick={() => restoreInput.current?.click()}>
            {spinnerOr(busy === "restore", <History className="h-4 w-4" />)} Choose backup
          </Button>
        )}

        <div className="border-t border-border/40" />

        {row(
          "Bulk upload",
          "Add many transactions from an Excel or CSV file.",
          <Button variant="outline" size="sm" className="gap-2" asChild>
            <Link href="/dashboard/import">
              <FileUp className="h-4 w-4" /> Open Import
            </Link>
          </Button>
        )}

        <input ref={restoreInput} type="file" accept=".csv,text/csv" className="hidden" onChange={pickFile} />

        {status && (
          <p
            role="status"
            className={`text-xs rounded-lg px-3 py-2 ${
              status.ok
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-500"
                : "bg-destructive/10 text-destructive"
            }`}
          >
            {status.msg}
          </p>
        )}
      </CardContent>

      <Dialog open={!!restore} onOpenChange={(open) => !open && setRestore(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Restore this backup?</DialogTitle>
            <DialogDescription>Only missing records are added.</DialogDescription>
          </DialogHeader>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <SortHeader column="record" sort={restoreSort.sort} onSort={restoreSort.toggle} className="px-0">Record</SortHeader>
                <SortHeader column="added" sort={restoreSort.sort} onSort={restoreSort.toggle} align="right">To add</SortHeader>
                <SortHeader column="skipped" sort={restoreSort.sort} onSort={restoreSort.toggle} align="right">Already here</SortHeader>
                <SortHeader column="invalid" sort={restoreSort.sort} onSort={restoreSort.toggle} align="right">Unreadable</SortHeader>
              </tr>
            </thead>
            <tbody>
              {restoreSort.sorted.map(([label, t]) => (
                <tr key={label} className="border-t border-border/40">
                  <td className="py-1.5">{label}</td>
                  <td className="text-right font-mono">{t.added}</td>
                  <td className="text-right font-mono text-muted-foreground">{t.skipped}</td>
                  <td className="text-right font-mono text-muted-foreground">{t.invalid}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!!restore?.summary.settings.length && (
            <p className="text-xs text-muted-foreground">
              {plural(restore.summary.settings.length, "budget setting")} that are blank here will be filled in.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRestore(null)}>Cancel</Button>
            <Button onClick={confirmRestore} disabled={!!busy || !restoreAdds}>
              {busy === "commit" && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {restoreAdds ? "Restore" : "Nothing to restore"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

    </Card>
  );
}
