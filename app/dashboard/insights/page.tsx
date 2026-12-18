import { getFinancialPosition } from "@/lib/actions/insights";
import { getSpendingInsights } from "@/lib/actions/spending-insights";
import { getAiNotes } from "@/lib/actions/ai-notes";
import { AiNotes } from "@/components/dashboard/ai-notes";
import {
  getCategoryComparison,
  getDailySpendingChart,
  getOverviewTrends,
  getUserBudget,
} from "@/lib/actions/dashboard-data";
import { SpendingInsights } from "@/components/dashboard/spending-insights";
import { InsightsOverview } from "@/components/dashboard/insights-overview";
import { FinancialHealth } from "@/components/dashboard/financial-health";
import { VitalGauges } from "@/components/dashboard/vital-gauges";
import { CategoryComparison } from "@/components/dashboard/category-comparison";
import { SpendingTrend } from "@/components/dashboard/spending-trend";
import { SectionTabs } from "@/components/dashboard/section-tabs";
import { PageHeader } from "@/components/dashboard/page-header";
import { formatINR } from "@/lib/finance";
import { Lightbulb } from "lucide-react";

export default async function InsightsPage() {
  const [position, spendingInsights, trends, daily, budget, categories, aiNotes] = await Promise.all([
    getFinancialPosition(),
    getSpendingInsights(),
    getOverviewTrends(),
    getDailySpendingChart(),
    getUserBudget(),
    getCategoryComparison(),
    getAiNotes(),
  ]);

  // One plain sentence about the most pressing thing this month.
  const overspent = position ? Math.round(position.monthExpense - position.monthIncome) : 0;
  const urgent = position?.vitals.find((v) => v.tone === "urgent");
  const headline = !position?.hasData
    ? "Your money, read plainly"
    : overspent > 0
      ? `You've spent ${formatINR(overspent)} more than you earned this month`
      : urgent
        ? `${urgent.label} needs your attention`
        : "You're on track this month";

  return (
    <div className="mx-auto w-full max-w-[880px] space-y-4 p-4 pt-6 md:p-6 md:pb-24 lg:p-8 lg:pb-24">
      <PageHeader icon={Lightbulb} eyebrow="Insights" title={headline} />

      <AiNotes notes={aiNotes} />

      {position && position.hasData ? (
        <SectionTabs
          tabs={[
            {
              label: "To do",
              content: (
                <>
                  <VitalGauges vitals={position.vitals} />
                  <FinancialHealth />
                </>
              ),
            },
            {
              label: "Spending",
              content: (
                <>
                  <CategoryComparison rows={categories} />
                  <SpendingTrend trends={trends} daily={daily} budget={budget} />
                  <SpendingInsights insights={spendingInsights} limit={3} />
                </>
              ),
            },
            { label: "Dues", content: <InsightsOverview position={position} /> },
          ]}
        />
      ) : (
        <div className="translucent-surface p-10 text-center">
          <p className="font-medium">Nothing to analyse yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
            Log a few transactions and set your income on the Budget page. Your
            position and AI suggestions will appear here.
          </p>
        </div>
      )}
    </div>
  );
}
