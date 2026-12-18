import mongoose, { Schema, Document, models } from "mongoose";

export type AiNoteKind = "insight" | "suggestion" | "summary";

/** A note written by an AI app connected to Perbudge, shown on the Insights page. */
export interface IAiNote extends Document {
  userId: mongoose.Types.ObjectId;
  kind: AiNoteKind;
  title: string;
  body: string;
  /** What it covers, e.g. "November 2026". */
  period?: string;
  /** The connected app's id, kept for tracing; not shown. */
  clientId?: string;
  /** A retry with the same key returns the note already saved. */
  requestId?: string;
  dismissed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const AiNoteSchema = new Schema<IAiNote>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, enum: ["insight", "suggestion", "summary"], default: "insight" },
    title: { type: String, required: true },
    body: { type: String, required: true },
    period: { type: String },
    clientId: { type: String },
    requestId: { type: String },
    dismissed: { type: Boolean, default: false },
  },
  { timestamps: true }
);
AiNoteSchema.index({ userId: 1, dismissed: 1, createdAt: -1 });
AiNoteSchema.index({ userId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: "string" } } });

const AiNote = (models.AiNote as mongoose.Model<IAiNote> | undefined) ?? mongoose.model<IAiNote>("AiNote", AiNoteSchema);
export default AiNote;
