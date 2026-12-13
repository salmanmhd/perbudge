/**
 * The weekly report as a PNG, for Telegram. Rendered with next/og, which only
 * supports flexbox: every element with several children needs display:flex.
 */
import { ImageResponse } from "next/og";
import type { FinancialSnapshot } from "@/lib/actions/finance-snapshot";
import { formatINR } from "@/lib/finance";

const WIDTH = 1080;
const INK = "#102a27";
const MUTED = "#5f7370";
const TEAL = "#0f766e";
// The app's category colours are oklch(), which next/og can't read.
const BARS = ["#0f766e", "#14a392", "#d97706", "#6366a8", "#c2566b"];

function Tile({ label, value, color = INK }: { label: string; value: string; color?: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 468,
        padding: "30px 36px",
        background: "#ffffff",
        borderRadius: 28,
      }}
    >
      <div style={{ fontSize: 28, color: MUTED }}>{label}</div>
      <div style={{ fontSize: 60, color, marginTop: 10 }}>{value}</div>
    </div>
  );
}

export async function renderReportImage(s: FinancialSnapshot, dateLabel: string): Promise<ArrayBuffer> {
  const savingsRate =
    s.monthlyIncome > 0 ? Math.round(((s.monthlyIncome - s.monthExpense) / s.monthlyIncome) * 100) : null;

  const tiles = [
    { label: "Spent this month", value: formatINR(s.monthExpense) },
    savingsRate !== null
      ? {
          label: "Savings rate",
          value: `${savingsRate}%`,
          color: savingsRate >= s.savingsTargetPct ? TEAL : "#b45309",
        }
      : { label: "Income logged", value: formatINR(s.monthIncome) },
    { label: "Last 7 days", value: formatINR(s.last7Spend) },
    ...(s.monthlyEmiTotal
      ? [{ label: "Monthly EMIs", value: formatINR(s.monthlyEmiTotal), color: "#b45309" }]
      : []),
    ...(s.receivable ? [{ label: "Owed to you", value: formatINR(s.receivable), color: TEAL }] : []),
    ...(s.payable ? [{ label: "You owe", value: formatINR(s.payable), color: "#dc2626" }] : []),
  ];

  const categories = s.categorySpend.slice(0, 5);
  const top = categories[0]?.amount || 1;

  // The image is sized to its content, so there's no empty space at the bottom.
  const height =
    330 +
    Math.ceil(tiles.length / 2) * 184 +
    (categories.length ? 150 + categories.length * 92 : 0) +
    110;

  const image = new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "#e9f5f2" }}>
        <div style={{ display: "flex", flexDirection: "column", background: TEAL, padding: "60px 60px 56px", height: 290 }}>
          <div style={{ fontSize: 30, color: "#c9ebe5" }}>{`Perbudge · ${dateLabel}`}</div>
          <div style={{ fontSize: 68, color: "#ffffff", marginTop: 18 }}>Weekly report</div>
          <div style={{ fontSize: 32, color: "#c9ebe5", marginTop: 10 }}>
            {`Hi ${s.displayName}, here's your money so far`}
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 24, padding: "40px 60px 0" }}>
          {tiles.map((t) => (
            <Tile key={t.label} {...t} />
          ))}
        </div>

        {categories.length > 0 && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              margin: "24px 60px 0",
              padding: "36px 36px 12px",
              background: "#ffffff",
              borderRadius: 28,
            }}
          >
            <div style={{ fontSize: 34, color: INK, marginBottom: 26 }}>Where money went</div>
            {categories.map((c, i) => (
              <div key={c.category} style={{ display: "flex", flexDirection: "column", height: 92 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 30, color: INK }}>
                  <div>{c.category}</div>
                  <div>{formatINR(c.amount)}</div>
                </div>
                <div style={{ display: "flex", height: 14, marginTop: 14, borderRadius: 7, background: "#eef3f2" }}>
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
      </div>
    ),
    { width: WIDTH, height }
  );

  return image.arrayBuffer();
}
