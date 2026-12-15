/**
 * Weekly and monthly reports as a PNG, for Telegram. Rendered with next/og,
 * which only supports flexbox: every element with several children needs
 * display:flex.
 */
import { ImageResponse } from "next/og";
import type { PeriodSummary } from "@/lib/period-summary";
import { formatINR } from "@/lib/finance";

const WIDTH = 1080;
const INK = "#102a27";
const MUTED = "#5f7370";
const TEAL = "#0f766e";
const AMBER = "#b45309";
const RED = "#dc2626";
// The app's category colours are oklch(), which next/og can't read.
const BARS = ["#0f766e", "#14a392", "#d97706", "#6366a8", "#c2566b"];

export interface PeriodCardInput {
  /** "Weekly report" or "November report". */
  title: string;
  /** "9 – 15 Dec 2026". */
  rangeLabel: string;
  name: string;
  /** What the comparison is against: "last week" or "last month". */
  than: string;
  summary: PeriodSummary;
}

function Tile({ label, value, sub, color = INK }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 304,
        padding: "28px 28px",
        background: "#ffffff",
        borderRadius: 28,
      }}
    >
      <div style={{ fontSize: 26, color: MUTED }}>{label}</div>
      <div style={{ fontSize: 50, color, marginTop: 10 }}>{value}</div>
      <div style={{ fontSize: 24, color: MUTED, marginTop: 8, height: 30 }}>{sub ?? ""}</div>
    </div>
  );
}

/** "12% more than last time" style comparison, empty when there's nothing to compare. */
function versus(now: number, before: number, than: string): { text: string; up: boolean } | null {
  if (before <= 0) return null;
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return { text: `same as ${than}`, up: false };
  return { text: `${Math.abs(pct)}% ${pct > 0 ? "more" : "less"} than ${than}`, up: pct > 0 };
}

export async function renderPeriodImage({ title, rangeLabel, name, than, summary: s }: PeriodCardInput): Promise<ArrayBuffer> {
  const spendVs = versus(s.expense, s.prev.expense, than);
  const saved = s.net;
  const categories = s.categories.slice(0, 5);
  const top = categories[0]?.amount || 1;
  const payees = s.payees.slice(0, 3);

  // The image is sized to its content, so there's no empty space at the bottom.
  const height =
    300 + 250 + 40 + (categories.length ? 130 + categories.length * 88 : 0) + (payees.length ? 40 + 110 + payees.length * 64 : 0) + 100;

  const image = new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "#e9f5f2" }}>
        <div style={{ display: "flex", flexDirection: "column", background: TEAL, padding: "56px 60px", height: 300 }}>
          <div style={{ fontSize: 30, color: "#c9ebe5" }}>{`Perbudge · ${rangeLabel}`}</div>
          <div style={{ fontSize: 70, color: "#ffffff", marginTop: 16 }}>{title}</div>
          <div style={{ fontSize: 32, color: "#c9ebe5", marginTop: 10 }}>{`Hi ${name}, here's how it went`}</div>
        </div>

        <div style={{ display: "flex", gap: 24, padding: "40px 60px 0" }}>
          <Tile
            label="Spent"
            value={formatINR(s.expense)}
            sub={spendVs?.text}
            color={spendVs?.up ? AMBER : INK}
          />
          <Tile label="Income" value={formatINR(s.income)} color={s.income > 0 ? TEAL : INK} />
          <Tile
            label={saved >= 0 ? "Saved" : "Overspent"}
            value={formatINR(Math.abs(saved))}
            sub={s.savingsRate !== null ? `${s.savingsRate}% of income` : undefined}
            color={saved >= 0 ? TEAL : RED}
          />
        </div>

        {categories.length > 0 && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              margin: "40px 60px 0",
              padding: "34px 36px 10px",
              background: "#ffffff",
              borderRadius: 28,
            }}
          >
            <div style={{ fontSize: 34, color: INK, marginBottom: 24 }}>Where money went</div>
            {categories.map((c, i) => (
              <div key={c.category} style={{ display: "flex", flexDirection: "column", height: 88 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 30, color: INK }}>
                  <div>{c.category}</div>
                  <div>{formatINR(c.amount)}</div>
                </div>
                <div style={{ display: "flex", height: 14, marginTop: 12, borderRadius: 7, background: "#eef3f2" }}>
                  <div
                    style={{
                      width: `${Math.max(2, Math.round((c.amount / top) * 100))}%`,
                      borderRadius: 7,
                      background: BARS[i],
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {payees.length > 0 && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              margin: "40px 60px 0",
              padding: "34px 36px 24px",
              background: "#ffffff",
              borderRadius: 28,
            }}
          >
            <div style={{ fontSize: 34, color: INK, marginBottom: 20 }}>Paid the most</div>
            {payees.map((p) => (
              <div
                key={p.name}
                style={{ display: "flex", justifyContent: "space-between", fontSize: 30, color: INK, height: 64 }}
              >
                <div>{p.name.length > 24 ? `${p.name.slice(0, 23)}…` : p.name}</div>
                <div>{formatINR(p.amount)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    ),
    { width: WIDTH, height }
  );

  return image.arrayBuffer();
}
