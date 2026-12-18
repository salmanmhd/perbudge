import { getBillsData } from "@/lib/actions/bills";
import { BillsPanel } from "@/components/dashboard/bills-panel";

export default async function BillsPage() {
  const data = await getBillsData();
  return (
    <div className="app-page">
      <BillsPanel {...data} />
    </div>
  );
}
