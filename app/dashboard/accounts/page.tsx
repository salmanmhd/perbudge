import { getAccounts } from "@/lib/actions/accounts";
import { AccountsPanel } from "@/components/dashboard/accounts-panel";

export default async function AccountsPage() {
  const accounts = await getAccounts();
  return (
    <div className="app-page">
      <AccountsPanel accounts={accounts} />
    </div>
  );
}
