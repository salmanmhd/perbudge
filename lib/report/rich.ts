/**
 * The weekly report as a Telegram rich message (headings and real tables).
 * Only the tags Telegram lists for "Rich HTML style" are used.
 */
import type { FinancialSnapshot } from "@/lib/actions/finance-snapshot";
import { AI_NAME } from "@/lib/ai/persona";
import { formatINR } from "@/lib/finance";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The AI note's light markdown (bold, bullets) as rich HTML. */
function noteToHtml(md: string): string {
  const out: string[] = [];
  let items: string[] = [];
  const flush = () => {
    if (items.length) out.push(`<ul>${items.join("")}</ul>`);
    items = [];
  };
  for (const raw of md.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const bullet = /^[-*•]\s+/.test(raw);
    const line = esc(raw.replace(/^([-*•]|#+)\s+/, "")).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    if (bullet) items.push(`<li>${line}</li>`);
    else {
      flush();
      out.push(`<p>${line}</p>`);
    }
  }
  flush();
  return out.join("");
}

const row = (label: string, value: string) =>
  `<tr><td>${esc(label)}</td><td align="right"><b>${esc(value)}</b></td></tr>`;

export function renderReportRichHtml(s: FinancialSnapshot, note: string | null, dateLabel: string): string {
  const savingsRate =
    s.monthlyIncome > 0 ? Math.round(((s.monthlyIncome - s.monthExpense) / s.monthlyIncome) * 100) : null;

  const summary = [
    row("Spent this month", formatINR(s.monthExpense)),
    savingsRate !== null
      ? row("Savings rate", `${savingsRate}%`)
      : row("Income logged", formatINR(s.monthIncome)),
    row("Last 7 days", formatINR(s.last7Spend)),
    s.monthlyEmiTotal ? row("Monthly EMIs", formatINR(s.monthlyEmiTotal)) : "",
    s.receivable ? row("Owed to you", formatINR(s.receivable)) : "",
    s.payable ? row("You owe", formatINR(s.payable)) : "",
  ].join("");

  const total = s.categorySpend.reduce((sum, c) => sum + c.amount, 0) || 1;
  const categories = s.categorySpend
    .slice(0, 5)
    .map(
      (c) =>
        `<tr><td>${esc(c.category)}</td><td align="right">${esc(formatINR(c.amount))}</td><td align="right">${Math.round(
          (c.amount / total) * 100
        )}%</td></tr>`
    )
    .join("");

  return [
    "<h2>Weekly report</h2>",
    `<p>Hi ${esc(s.displayName)}, here's your money so far · ${esc(dateLabel)}</p>`,
    `<table bordered striped>${summary}</table>`,
    categories
      ? `<h3>Where money went</h3><table bordered striped><tr><th>Category</th><th>Spent</th><th>Share</th></tr>${categories}</table>`
      : "",
    note ? `<h3>${esc(AI_NAME)}'s weekly note</h3>${noteToHtml(note)}` : "",
  ].join("");
}
