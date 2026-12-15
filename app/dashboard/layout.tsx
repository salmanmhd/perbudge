import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { DashboardNavigation } from "@/components/dashboard/sidebar";
import { CategoriesProvider } from "@/components/categories/categories-provider";
import { getUserCategories } from "@/lib/actions/categories";
import { OfflineSync } from "@/components/pwa/offline-sync";
import { PullToRefresh } from "@/components/pwa/pull-to-refresh";
import { UpdateOnResume } from "@/components/pwa/update-on-resume";
import { DebugStrip } from "@/components/pwa/debug-strip";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { userId } = await auth();
  if (!userId) {
    redirect("/sign-in");
  }

  const categories = await getUserCategories();

  return (
    <CategoriesProvider categories={categories}>
    <div className="flex flex-col md:flex-row min-h-screen app-canvas">
      <PullToRefresh />
      <OfflineSync owner={userId} />
      <UpdateOnResume />
      <DebugStrip />
      <DashboardNavigation />
      <div className="flex-1 flex flex-col min-w-0 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0 w-full">
        {children}
      </div>
    </div>
    </CategoriesProvider>
  );
}
