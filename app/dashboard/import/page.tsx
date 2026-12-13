import { FileUp } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { ImportPanel } from "@/components/dashboard/import-panel";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { getCategoriesForUserId } from "@/lib/categories-store";
import { listBatches } from "@/lib/data/bulk-import";

export default async function ImportPage() {
  const userId = await ensureUserInDb();
  const [categories, batches] = userId
    ? await Promise.all([getCategoriesForUserId(userId), listBatches(userId)])
    : [[], []];

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-4 pt-6 md:p-6 md:pb-24 lg:p-8 lg:pb-24">
      <PageHeader
        icon={FileUp}
        eyebrow="Import"
        title="Add many transactions at once"
        subtitle="Upload an Excel or CSV file. What you've already logged is left out."
      />
      <ImportPanel categories={categories.map((c) => c.label)} batches={batches} />
    </div>
  );
}
