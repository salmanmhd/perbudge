import mongoose, { Schema, Document, models } from "mongoose";

/** AI recap of one finished month, generated once and kept. */
export interface IMonthlySummary extends Document {
  userId: mongoose.Types.ObjectId;
  /** "YYYY-MM" */
  month: string;
  text: string;
  aiModel?: string;
  createdAt: Date;
  updatedAt: Date;
}

const MonthlySummarySchema = new Schema<IMonthlySummary>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    month: { type: String, required: true },
    text: { type: String, required: true },
    aiModel: { type: String },
  },
  { timestamps: true }
);

MonthlySummarySchema.index({ userId: 1, month: 1 }, { unique: true });

const MonthlySummary =
  (models.MonthlySummary as mongoose.Model<IMonthlySummary> | undefined) ??
  mongoose.model<IMonthlySummary>("MonthlySummary", MonthlySummarySchema);

export default MonthlySummary;
