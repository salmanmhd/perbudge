"use server";

import type { Content } from "@google/genai";
import { auth } from "@clerk/nextjs/server";
import { ensureUserInDb } from "@/lib/actions/dashboard-data";
import { cachedAi } from "@/lib/ai/cache";
import { buildAiContext } from "@/lib/actions/finance-snapshot";
import { generateJson, generateText } from "@/lib/ai/client";
import { chatSystem, dataBlock, HEALTH_SYSTEM } from "@/lib/ai/prompts";
import { FINDINGS_SCHEMA, readFindings, type Finding } from "@/lib/ai/findings";

/** Enough to follow a conversation without the cost growing forever. */
const MAX_TURNS = 12;
const MAX_CHARS = 2000;

export async function chatWithAi(messageHistory: { role: string; content: string }[]) {
  const { userId } = await auth();
  if (!userId) return { success: false, text: "Please sign in again." };

  const contents: Content[] = messageHistory.slice(-MAX_TURNS).map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: String(m.content).slice(0, MAX_CHARS) }],
  }));
  // The conversation sent to the model has to open with the user.
  while (contents[0]?.role === "model") contents.shift();
  if (!contents.length) return { success: false, text: "Ask me something about your money." };

  try {
    const context = (await buildAiContext()) || "Nothing has been recorded yet.";
    const result = await generateText(contents, { system: chatSystem(context) });
    return result.success
      ? { success: true, text: result.data }
      : { success: false, text: result.error };
  } catch (error) {
    console.error("Chat error:", error);
    return { success: false, text: "Sorry, something went wrong. Please try again." };
  }
}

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
