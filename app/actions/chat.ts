"use server";

import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { cachedAi } from "@/lib/ai/cache";
import { buildAiContext } from "@/lib/actions/finance-snapshot";
import { generateJson } from "@/lib/ai/client";
import { dataBlock, HEALTH_SYSTEM } from "@/lib/ai/prompts";
import { FINDINGS_SCHEMA, readFindings, type Finding } from "@/lib/ai/findings";

/** Prioritised findings for the Insights page. */
export async function analyzeFinances(fresh = false): Promise<{
  success: boolean;
  issues: Finding[];
  error?: string;
}> {
  const userId = await ensureUserInDb();
  if (!userId) return { success: false, issues: [], error: "Please sign in again." };

  try {
    const context = await buildAiContext();
    if (!context) return { success: true, issues: [] };

    const input = dataBlock(context);
    const result = await cachedAi(
      userId,
      "health",
      HEALTH_SYSTEM + input,
      () =>
        generateJson(input, {
          system: HEALTH_SYSTEM,
          schema: FINDINGS_SCHEMA,
          read: readFindings,
          fallbackError: "Could not analyse your finances right now.",
        }),
      fresh
    );
    return result.success
      ? { success: true, issues: result.data }
      : { success: false, issues: [], error: result.error };
  } catch (error) {
    console.error("analyzeFinances error:", error);
    return { success: false, issues: [], error: "Could not analyse your finances right now." };
  }
}
