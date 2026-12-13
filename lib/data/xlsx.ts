/**
 * Just enough .xlsx support for bulk upload, without a dependency: read the
 * first sheet of a workbook, and write the blank template users fill in.
 * Runs in the browser and in Node (both have DecompressionStream).
 */

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/* ── Reading ─────────────────────────────────────────────────────── */

async function unzip(buffer: ArrayBuffer): Promise<(name: string) => Promise<string | null>> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // The end-of-central-directory record sits in the last 64 KB.
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip file");

  const entries = new Map<string, { method: number; size: number; offset: number }>();
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const nameLength = view.getUint16(at + 28, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, {
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      offset: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }

  return async (name) => {
    const e = entries.get(name);
    if (!e) return null;
    // The local header has its own name and extra lengths.
    const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true);
    const data = bytes.slice(start, start + e.size);
    if (e.method === 0) return decoder.decode(data);
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Response(stream).text();
  };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const unescapeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] !== "#") return ENTITIES[code] ?? all;
    const n = code[1] === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return String.fromCodePoint(n);
  });

/** All text inside <t> tags, ignoring Japanese phonetic guides. */
function textOf(xml: string): string {
  let out = "";
  for (const m of xml.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += m[1];
  return unescapeXml(out);
}

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

const columnIndex = (ref: string) => {
  let n = 0;
  for (const c of ref.match(/^[A-Z]+/)?.[0] ?? "A") n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
};

export interface Sheet {
  /** Sheet row number and cell text, skipping blank rows. */
  records: { line: number; cells: string[] }[];
  /** Workbooks made on old Macs count dates from 1904. */
  date1904: boolean;
}

export async function readXlsx(buffer: ArrayBuffer): Promise<Sheet> {
  const file = await unzip(buffer);
  const workbook = await file("xl/workbook.xml");
  if (!workbook) throw new Error("not a workbook");

  const firstId = attr(workbook.match(/<sheet\s[^>]*>/)?.[0] ?? "", "r:id");
  const rels = (await file("xl/_rels/workbook.xml.rels")) ?? "";
  const rel = [...rels.matchAll(/<Relationship\s[^>]*>/g)].find((m) => attr(m[0], "Id") === firstId)?.[0];
  const target = attr(rel ?? "", "Target") ?? "worksheets/sheet1.xml";
  const sheet = await file(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
  if (sheet === null) throw new Error("sheet not found");

  const shared = [...((await file("xl/sharedStrings.xml")) ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    textOf(m[1])
  );

  const records: Sheet["records"] = [];
  let line = 0;
  for (const row of sheet.matchAll(/<row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    line = Number(attr(row[1] ?? "", "r") ?? line + 1);
    const cells: string[] = [];
    let column = 0;
    for (const c of (row[2] ?? "").matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(c[1] ?? "", "r");
      if (ref) column = columnIndex(ref);
      const type = attr(c[1] ?? "", "t");
      const body = c[2] ?? "";
      const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = "";
      if (type === "inlineStr") value = textOf(body);
      else if (raw !== undefined) {
        if (type === "s") value = shared[Number(raw)] ?? "";
        else if (type === "str") value = unescapeXml(raw);
        else value = String(Number(raw)); // normalises 1.45E3
      }
      cells[column++] = value;
    }
    if (cells.some((v) => v?.trim())) records.push({ line, cells: Array.from(cells, (v) => v ?? "") });
  }

  return { records, date1904: /date1904="(1|true)"/.test(workbook) };
}

/** Excel stores a date as days since 30 Dec 1899 (or 1 Jan 1904). */
export function excelDate(value: string, date1904 = false): string {
  const serial = Number(value);
  if (!/^\d+(\.\d+)?$/.test(value) || serial < 1 || serial > 110_000) return value;
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(epoch + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10);
}

/* ── Writing the template ────────────────────────────────────────── */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** An uncompressed zip: the template is a few kilobytes. */
function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;

  const header = (length: number, fill: (v: DataView) => void) => {
    const bytes = new Uint8Array(length);
    fill(new DataView(bytes.buffer));
    return bytes;
  };

  for (const [name, content] of files) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(content);
    const crc = crc32(data);
    // Shared by both headers, starting at "version needed".
    const common = (v: DataView, at: number) => {
      v.setUint16(at, 20, true);
      v.setUint16(at + 2, 0x0800, true); // UTF-8 names
      v.setUint16(at + 8, 0x21, true); // 1 Jan 1980
      v.setUint32(at + 10, crc, true);
      v.setUint32(at + 14, data.length, true);
      v.setUint32(at + 18, data.length, true);
      v.setUint16(at + 22, nameBytes.length, true);
    };
    const local = header(30, (v) => {
      v.setUint32(0, 0x04034b50, true);
      common(v, 4);
    });
    const central = header(46, (v) => {
      v.setUint32(0, 0x02014b50, true);
      v.setUint16(4, 20, true);
      common(v, 6);
      v.setUint32(42, offset, true);
    });
    parts.push(local, nameBytes, data);
    directory.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }

  const size = directory.reduce((n, p) => n + p.length, 0);
  const end = header(22, (v) => {
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, files.length, true);
    v.setUint16(10, files.length, true);
    v.setUint32(12, size, true);
    v.setUint32(16, offset, true);
  });

  const all = [...parts, ...directory, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const letter = (i: number) => String.fromCharCode(65 + i);

function sheetXml(rows: string[][], extra: { cols?: string; validations?: string } = {}, boldHeader = true): string {
  const data = rows
    .map(
      (cells, r) =>
        `<row r="${r + 1}">${cells
          .map(
            (v, c) =>
              `<c r="${letter(c)}${r + 1}" t="inlineStr"${r === 0 && boldHeader ? ' s="2"' : ""}><is><t>${escapeXml(v)}</t></is></c>`
          )
          .join("")}</row>`
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${
    extra.cols ?? ""
  }<sheetData>${data}</sheetData>${extra.validations ?? ""}</worksheet>`;
}

/**
 * The file users fill in. Sheet 1 is empty under its headings (examples live on
 * sheet 2, so they can't be imported by accident); sheet 3 feeds the dropdowns.
 */
export function buildTemplate(header: readonly string[], examples: string[][], categories: string[]) {
  const col = (name: string) => letter(header.indexOf(name));
  const list = (name: string, formula: string) =>
    `<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="${col(name)}2:${col(name)}100000"><formula1>${formula}</formula1></dataValidation>`;
  const validations = [
    list("type", '"expense,income,transfer"'),
    list("category", `Lists!$A$1:$A$${Math.max(1, categories.length)}`),
    list("payment_mode", '"cash,credit_card"'),
    list("recurring", '"yes,no"'),
  ];
  const cols = `<cols>${header
    .map(
      (name, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${name === "description" ? 34 : 16}" customWidth="1"${
          name === "date" ? ' style="1"' : ""
        }/>`
    )
    .join("")}</cols>`;

  const rel = (id: number, type: string, target: string) =>
    `<Relationship Id="rId${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
  const rels = (body: string) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`;
  const names = ["Transactions", "How to fill", "Lists"];
  const type = (part: string, kind: string) =>
    `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml"/>`;

  return zip([
    [
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type(
        "/xl/workbook.xml",
        "sheet.main"
      )}${type("/xl/styles.xml", "styles")}${names.map((_, i) => type(`/xl/worksheets/sheet${i + 1}.xml`, "worksheet")).join("")}</Types>`,
    ],
    ["_rels/.rels", rels(rel(1, "officeDocument", "xl/workbook.xml"))],
    [
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names
        .map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("")}</sheets></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      rels(names.map((_, i) => rel(i + 1, "worksheet", `worksheets/sheet${i + 1}.xml`)).join("") + rel(4, "styles", "styles.xml")),
    ],
    [
      "xl/styles.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf xfId="0"/><xf numFmtId="164" xfId="0" applyNumberFormat="1"/><xf fontId="1" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    ],
    ["xl/worksheets/sheet1.xml", sheetXml([[...header]], { cols, validations: `<dataValidations count="${validations.length}">${validations.join("")}</dataValidations>` })],
    ["xl/worksheets/sheet2.xml", sheetXml([[...header], ...examples], { cols })],
    ["xl/worksheets/sheet3.xml", sheetXml((categories.length ? categories : ["Others"]).map((c) => [c]), {}, false)],
  ]);
}
