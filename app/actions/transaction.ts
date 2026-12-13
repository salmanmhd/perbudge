"use server";

import { auth } from "@clerk/nextjs/server";
import { getUserCategories } from "@/lib/actions/categories";
import { parseTransactionText } from "@/lib/ai/parse-transaction";

export async function parseTransactionNLP(text: string) {
  const { userId } = await auth();
  if (!userId) return { success: false as const, error: "Please sign in again." };

  const input = String(text).trim().slice(0, 300);
  if (!input) return { success: false as const, error: "Type what you spent or earned." };

  try {
    const result = await parseTransactionText(input, await getUserCategories());
    if (!result.success) return { success: false as const, error: result.error };
    if (result.data.amount <= 0) {
      return { success: false as const, error: "Add an amount, like \"250 lunch\"." };
    }
    return { success: true as const, data: result.data };
  } catch (error) {
    console.error("NLP parse error:", error);
    return { success: false as const, error: "Could not understand the transaction." };
  }
}
