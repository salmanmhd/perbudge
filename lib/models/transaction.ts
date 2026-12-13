import mongoose, { Schema, Document, models } from "mongoose";

export type PaymentMode = "cash" | "credit_card";

export interface ITransaction extends Document {
  userId: mongoose.Types.ObjectId;
  amount: number;
  category: string;
  type: "income" | "expense" | "transfer";
  paymentMode: PaymentMode;
  /** Optional link to a specific account/card (drives credit-card tracking) */
  accountId?: mongoose.Types.ObjectId;
  note?: string;
  tags: string[];
  counterparty?: string;
  date: Date;
  isRecurring: boolean;
  /** Set by bulk upload; unique per user so a file can't be imported twice. */
  importKey?: string;
  /** The upload that added this record, so the whole upload can be undone. */
  importBatchId?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const TransactionSchema = new Schema<ITransaction>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    amount: { type: Number, required: true },
    category: { type: String, required: true },
    type: { type: String, enum: ["income", "expense", "transfer"], required: true },
    paymentMode: { type: String, enum: ["cash", "credit_card"], default: "cash" },
    accountId: { type: Schema.Types.ObjectId, ref: "Account" },
    note: { type: String },
    tags: { type: [String], default: [] },
    counterparty: { type: String },
    date: { type: Date, required: true, default: Date.now },
    isRecurring: { type: Boolean, default: false },
    importKey: { type: String },
    importBatchId: { type: Schema.Types.ObjectId },
  },
  { timestamps: true }
);

// Nearly every query is "this user's transactions in a date range".
TransactionSchema.index({ userId: 1, date: -1 });
TransactionSchema.index({ userId: 1, type: 1, date: -1 });
TransactionSchema.index(
  { userId: 1, importKey: 1 },
  { unique: true, partialFilterExpression: { importKey: { $type: "string" } } }
);

TransactionSchema.index({ userId: 1, importBatchId: 1 }, { sparse: true });

const Transaction = (models.Transaction as mongoose.Model<ITransaction> | undefined) ?? mongoose.model<ITransaction>("Transaction", TransactionSchema);

export default Transaction;
