/** Shared shape for the cards returned by the health check and budget coach. */
import { Type, type Schema } from "@google/genai";

export type Level = "good" | "watch" | "urgent";

export interface Finding {
  title: string;
  level: Level;
  detail: string;
  action: string;
}

export const FINDINGS_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: "Headline of 3 to 6 words." },
      level: { type: Type.STRING, enum: ["good", "watch", "urgent"] },
      detail: { type: Type.STRING, description: "One or two sentences with the actual figures." },
      action: { type: Type.STRING, description: "One concrete next step, one sentence." },
    },
    required: ["title", "level", "detail", "action"],
  },
};

export function readFindings(value: unknown): Finding[] {
  if (!Array.isArray(value)) throw new Error("Expected a list of findings");
  const findings = (value as Partial<Finding>[]).filter(
    (f): f is Finding =>
      !!f?.title && !!f.detail && !!f.action && ["good", "watch", "urgent"].includes(f.level ?? "")
  );
  if (!findings.length) throw new Error("No usable findings");
  return findings.slice(0, 6);
}
