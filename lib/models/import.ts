import mongoose, { Schema, models } from "mongoose";

/** One bulk upload, kept so it can be undone. */
export interface IImportBatch {
  userId: mongoose.Types.ObjectId;
  fileName: string;
  /** Entries whose date was changed to the file's date. */
  redated: { txId: mongoose.Types.ObjectId; oldDate: Date; setKey: boolean }[];
  createdAt: Date;
}

/** A row of an uploaded file the account has already dealt with. */
export interface IImportKey {
  userId: mongoose.Types.ObjectId;
  key: string;
  batchId: mongoose.Types.ObjectId;
  state: "imported" | "excluded" | "owed" | "matched";
}

const BatchSchema = new Schema<IImportBatch>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    fileName: { type: String, required: true },
    redated: {
      type: [{ _id: false, txId: Schema.Types.ObjectId, oldDate: Date, setKey: Boolean }],
      default: [],
    },
  },
  { timestamps: true }
);

const KeySchema = new Schema<IImportKey>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  key: { type: String, required: true },
  batchId: { type: Schema.Types.ObjectId, required: true },
  state: { type: String, enum: ["imported", "excluded", "owed", "matched"], required: true },
});
KeySchema.index({ userId: 1, key: 1 }, { unique: true });
KeySchema.index({ userId: 1, batchId: 1 });

export const ImportBatch =
  (models.ImportBatch as mongoose.Model<IImportBatch> | undefined) ??
  mongoose.model<IImportBatch>("ImportBatch", BatchSchema);

export const ImportKey =
  (models.ImportKey as mongoose.Model<IImportKey> | undefined) ?? mongoose.model<IImportKey>("ImportKey", KeySchema);
