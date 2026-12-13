import { getLedger } from "@/lib/actions/ledger";
import { OwedPanel } from "@/components/dashboard/owed-panel";

export default async function OwedPage() {
  const [personal, client] = await Promise.all([
    getLedger("personal"),
    getLedger("client"),
  ]);
  return (
    <div className="app-page">
      <OwedPanel personal={personal} client={client} />
    </div>
  );
}
