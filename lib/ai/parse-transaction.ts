/** Natural-language transaction parsing. Server code only. */
import { Type } from "@google/genai";
import { generateJson } from "@/lib/ai/client";
import { parserSystem } from "@/lib/ai/prompts";
import { categoriesForType, type Category } from "@/lib/categories";
import { round2 } from "@/lib/finance";
import { istDateKey, istParts } from "@/lib/time";

export interface ParsedTransaction {
  amount: number;
  category: string;
  type: "income" | "expense" | "transfer";
  paymentMode: "cash" | "credit_card";
  description: string;
  counterparty: string;
  /** YYYY-MM-DD, never in the future. */
  date: string;
  isRecurring: boolean;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function parseTransactionText(text: string, categories: Category[]) {
  const today = istDateKey();
  const labels = (type: string) => categoriesForType(categories, type).map((c) => c.label);

  return generateJson<ParsedTransaction>(text, {
    speed: "fast",
    system: parserSystem(`${WEEKDAYS[istParts().weekday]}, ${today}`, labels("expense"), labels("income")),
    fallbackError: "Could not understand that. Try something like \"250 lunch\".",
    schema: {
      type: Type.OBJECT,
      properties: {
        amount: { type: Type.NUMBER },
        category: { type: Type.STRING, enum: [...new Set(categories.map((c) => c.label))] },
        type: { type: Type.STRING, enum: ["income", "expense", "transfer"] },
        paymentMode: { type: Type.STRING, enum: ["cash", "credit_card"] },
        description: { type: Type.STRING },
        counterparty: { type: Type.STRING },
        date: { type: Type.STRING },
        isRecurring: { type: Type.BOOLEAN },
      },
      required: ["amount", "category", "type", "paymentMode", "description", "counterparty", "date", "isRecurring"],
    },
    read: (value) => {
      const p = value as Partial<ParsedTransaction>;
      if (typeof p.amount !== "number" || !p.type) throw new Error("Incomplete transaction");
      const date = p.date && /^\d{4}-\d{2}-\d{2}$/.test(p.date) && p.date <= today ? p.date : today;
      return {
        amount: round2(Math.abs(p.amount)),
        category: p.category || "Others",
        type: p.type,
        paymentMode: p.paymentMode === "credit_card" ? "credit_card" : "cash",
        description: String(p.description ?? "").trim().slice(0, 80),
        counterparty: String(p.counterparty ?? "").trim().slice(0, 80),
        date,
        isRecurring: !!p.isRecurring,
      };
    },
  });
}
