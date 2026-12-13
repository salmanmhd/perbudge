import { getBudgetPlan } from "@/lib/actions/budget";
import { BudgetPanel } from "@/components/dashboard/budget-panel";

export default async function BudgetPage() {
  const plan = await getBudgetPlan();
  return (
    <div className="app-page">
      <BudgetPanel plan={plan} />
    </div>
  );
}
