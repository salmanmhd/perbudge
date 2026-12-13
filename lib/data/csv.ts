/** Minimal CSV reading and writing (RFC 4180), no dependencies. */

/** Spreadsheets run cells starting with these as formulas. */
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: unknown): string {
  let s = value === undefined || value === null ? "" : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** BOM included so Excel reads ₹ and Indian languages correctly. */
export function toCsv(header: readonly string[], rows: Record<string, unknown>[]): string {
  const lines = [header.join(","), ...rows.map((r) => header.map((h) => cell(r[h])).join(","))];
  return `﻿${lines.join("\r\n")}\r\n`;
}

export interface CsvRow {
  /** Line number in the file (the header is line 1). */
  line: number;
  values: Record<string, string>;
}

export function parseCsv(input: string): { header: string[]; rows: CsvRow[] } {
  const text = input.replace(/^﻿/, "");
  const records: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let start = 1;

  const endRecord = () => {
    cells.push(field);
    if (cells.some((c) => c.trim() !== "")) records.push({ line: start, cells });
    cells = [];
    field = "";
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else {
        if (c === "\n") line++;
        field += c;
      }
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      cells.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRecord();
      line++;
      start = line;
    } else field += c;
  }
  if (field !== "" || cells.length) endRecord();

  return recordsToRows(records);
}

/** The first record is the header; the rest become rows keyed by it. */
export function recordsToRows(records: { line: number; cells: string[] }[]): {
  header: string[];
  rows: CsvRow[];
} {
  if (!records.length) return { header: [], rows: [] };
  const header = records[0].cells.map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const rows = records.slice(1).map(({ line, cells }) => ({
    line,
    values: Object.fromEntries(
      header.map((h, i) => {
        const v = (cells[i] ?? "").trim();
        // Undo the formula guard added by toCsv.
        return [h, v.startsWith("'") && FORMULA_START.test(v.slice(1)) ? v.slice(1) : v];
      })
    ),
  }));
  return { header, rows };
}
