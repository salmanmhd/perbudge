import { Settings } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { SettingsPanel } from "@/components/dashboard/settings-panel";
import { ReportSettings } from "@/components/dashboard/report-settings";
import { CategoryManager } from "@/components/categories/category-manager";
import { TelegramSettings } from "@/components/dashboard/telegram-settings";
import { DataSettings } from "@/components/dashboard/data-settings";
import { getWeeklyReportEnabled } from "@/app/actions/report";
import { getTelegramStatus } from "@/app/actions/telegram";

export default async function SettingsPage() {
  const [weeklyEnabled, telegramLinked] = await Promise.all([
    getWeeklyReportEnabled(),
    getTelegramStatus(),
  ]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4 pt-6 md:p-6 md:pb-24 lg:p-8 lg:pb-24">
      <PageHeader icon={Settings} eyebrow="Settings" title="Make it yours" subtitle="Categories, Telegram, email reports, your data and theme." />
      <CategoryManager />
      <TelegramSettings initialLinked={telegramLinked} />
      <ReportSettings initialEnabled={weeklyEnabled} />
      <DataSettings />
      <SettingsPanel />
    </div>
  );
}

