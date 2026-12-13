import { generateText } from "@/lib/ai/client";
import { MONTH_INSIGHT_SYSTEM, dataBlock } from "@/lib/ai/prompts";
import { formatINR } from "@/lib/finance";
import { istParts } from "@/lib/time";

export interface MonthInsightInput {
  monthName: string;
  totalSpend: number;
  count: number;
  categoryBreakdown: { label: string; amount: number; percentage: number }[];
}

/** One or two sentences under the Telegram /analysis breakdown. */
export async function monthInsight(data: MonthInsightInput): Promise<string | null> {
  const { day, daysInMonth } = istParts();
  const brief = [
    `Month: ${data.monthName}, day ${day} of ${daysInMonth}`,
    `Spent: ${formatINR(data.totalSpend)} across ${data.count} expenses`,
    "By category:",
    ...data.categoryBreakdown.map((c) => `- ${c.label}: ${formatINR(c.amount)} (${c.percentage}%)`),
  ].join("\n");

  const result = await generateText(dataBlock(brief), { system: MONTH_INSIGHT_SYSTEM, speed: "fast" });
  return result.success ? result.data : null;
}
