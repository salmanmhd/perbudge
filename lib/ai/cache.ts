/**
 * Reuses the last answer while its input is unchanged, so opening a page twice
 * doesn't spend AI quota twice. Server code only: it takes a user id.
 */
import { createHash } from "crypto";
import type mongoose from "mongoose";
import AiCache from "@/lib/models/ai-cache";
import type { AiResult } from "@/lib/ai/client";

export async function cachedAi<T>(
  userId: mongoose.Types.ObjectId,
  kind: string,
  input: string,
  generate: () => Promise<AiResult<T>>,
  /** Set for a manual re-run. */
  fresh = false
): Promise<{ success: true; data: T } | { success: false; error: string }> {
  const hash = createHash("sha1").update(input).digest("hex");
  if (!fresh) {
    const hit = await AiCache.findOne({ userId, kind, hash }).lean();
    if (hit) return { success: true, data: hit.data as T };
  }

  const result = await generate();
  if (result.success) {
    // A failed write only costs a repeat call next time.
    await AiCache.updateOne({ userId, kind }, { hash, data: result.data }, { upsert: true }).catch(() => {});
  }
  return result;
}
