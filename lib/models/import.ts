import mongoose, { Schema, models } from "mongoose";
import type { ImportRow, RowEdit } from "@/lib/data/import-rows";

/** One bulk upload, kept so it can be undone. */
export interface IImportBatch {
  userId: mongoose.Types.ObjectId;
  fileName: string;
  /** The saved draft and month (YYYY-MM) this came from. */
  draftId?: mongoose.Types.ObjectId;
  month?: string;
  /** Rows handed over, how many were already there, and how many were left out by choice. */
  read?: number;
  skipped?: number;
  excluded?: number;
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
    draftId: { type: Schema.Types.ObjectId },
    month: { type: String },
    read: { type: Number, default: 0 },
    skipped: { type: Number, default: 0 },
    excluded: { type: Number, default: 0 },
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

/** An uploaded file kept until its months have been imported. One per user. */
export interface IImportDraft {
  userId: mongoose.Types.ObjectId;
  fileName: string;
  errors_: { line: number; error: string }[];
  /** Months already imported, YYYY-MM. */
  done: string[];
  /** False while rows are still arriving. */
  ready: boolean;
}

/** One row of a draft: the file's values plus what the user changed. */
export interface IImportDraftRow {
  userId: mongoose.Types.ObjectId;
  draftId: mongoose.Types.ObjectId;
  line: number;
  row: ImportRow;
  edit?: RowEdit;
  action?: string;
  who?: string;
}

const DraftSchema = new Schema<IImportDraft>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    fileName: { type: String, required: true },
    errors_: { type: [{ _id: false, line: Number, error: String }], default: [] },
    done: { type: [String], default: [] },
    ready: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const DraftRowSchema = new Schema<IImportDraftRow>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  draftId: { type: Schema.Types.ObjectId, required: true },
  line: { type: Number, required: true },
  row: { type: Schema.Types.Mixed, required: true },
  edit: { type: Schema.Types.Mixed },
  action: { type: String },
  who: { type: String },
});
DraftRowSchema.index({ draftId: 1, line: 1 }, { unique: true });

export const ImportDraft =
  (models.ImportDraft as mongoose.Model<IImportDraft> | undefined) ??
  mongoose.model<IImportDraft>("ImportDraft", DraftSchema);

export const ImportDraftRow =
  (models.ImportDraftRow as mongoose.Model<IImportDraftRow> | undefined) ??
  mongoose.model<IImportDraftRow>("ImportDraftRow", DraftRowSchema);
