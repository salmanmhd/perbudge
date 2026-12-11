"use server";

import { Type } from "@google/genai";
import { generateWithModelFallback } from "@/lib/ai-audit";
import { getUserCategories } from "@/lib/actions/categories";

export async function parseTransactionNLP(text: string) {
  try {
    const cats = await getUserCategories().catch(() => []);
    const catList = cats.length
      ? cats.map((c) => c.label).join(", ")
      : "Food, Transport, Rent, Salary, Entertainment, Shopping, Health, Education, Bills, Others";
    const result = await generateWithModelFallback(
      `Parse the following transaction text into a structured JSON object. Focus on typical Indian spending contexts.
Text: "${text}"`,
      {
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              amount: { type: Type.NUMBER, description: "The absolute numeric amount of the transaction." },
              category: { type: Type.STRING, description: `One of the user's categories: ${catList}. Use the exact name; pick the closest match, or Others.` },
              type: { type: Type.STRING, enum: ["income", "expense", "transfer"], description: "Whether this is an income, expense, or transfer." },
              paymentMode: { type: Type.STRING, enum: ["cash", "credit_card"], description: "Payment mode. Use 'credit_card' only if the text explicitly mentions credit card. For UPI, bank, cash, or any other mode use 'cash'." },
              description: { type: Type.STRING, description: "Short description of what it was, 1-4 words, e.g. 'Milk', 'Petrol', 'Dinner with Rahul'." },
              counterparty: { type: Type.STRING, description: "Who the money was paid to or received from (e.g., Rahul, Starbucks). Leave empty if not applicable." },
              tags: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Any relevant tags." },
              isRecurring: { type: Type.BOOLEAN, description: "True if the text implies this is a recurring payment (e.g., 'monthly', 'subscription')." }
            },
            required: ["amount", "category", "type", "description", "paymentMode", "isRecurring"],
          },
        },
      }
    );

    if (!result.success || !result.text) {
      throw new Error(result.error || "Failed to parse transaction");
    }

    const parsedData = JSON.parse(result.text);
    return { success: true, data: parsedData };
  } catch (error) {
    console.error("NLP Parse Error:", error);
    return { success: false, error: "Could not understand the transaction." };
  }
}
