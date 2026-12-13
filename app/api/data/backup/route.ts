import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { buildBackupCsv } from "@/lib/data/backup";
import { istDateKey } from "@/lib/time";

export const dynamic = "force-dynamic";

/** Downloads everything the signed-in user has recorded, as one CSV. */
export async function GET() {
  const userId = await ensureUserInDb();
  if (!userId) return new Response("Please sign in.", { status: 401 });

  return new Response(await buildBackupCsv(userId), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="perbudge-backup-${istDateKey()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
