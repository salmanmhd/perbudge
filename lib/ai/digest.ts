import { generateText } from "@/lib/ai/client";
import { DIGEST_SYSTEM, dataBlock } from "@/lib/ai/prompts";

/**
 * Weekly digest from a finance snapshot. Null when the AI is unavailable, so the
 * email never carries an error message as if it were advice.
 */
export async function generateDigestFromContext(context: string): Promise<string | null> {
  const result = await generateText(dataBlock(context), { system: DIGEST_SYSTEM });
  return result.success ? result.data : null;
}
