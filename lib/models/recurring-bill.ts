import mongoose, { Schema, Document, models } from "mongoose";

/** A bill that comes round every month: rent, a subscription, a SIP, school fees. */
export interface IRecurringBill extends Document {
  userId: mongoose.Types.ObjectId;
  name: string;
  amount: number;
  /** Day of the month it is due (1-31; short months use their last day). */
  dayOfMonth: number;
  category: string;
  /** Paid on a credit card, if so. */
  accountId?: mongoose.Types.ObjectId;
  /** Remind this many days before it is due. */
  remindDaysBefore: number;
  active: boolean;
  /** "YYYY-MM" of the latest month it was paid for. */
  lastPaidMonth?: string;
  createdAt: Date;
  updatedAt: Date;
}

const RecurringBillSchema = new Schema<IRecurringBill>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true },
    amount: { type: Number, required: true },
    dayOfMonth: { type: Number, required: true, min: 1, max: 31 },
    category: { type: String, required: true },
    accountId: { type: Schema.Types.ObjectId, ref: "Account" },
    remindDaysBefore: { type: Number, default: 1, min: 0, max: 14 },
    active: { type: Boolean, default: true },
    lastPaidMonth: { type: String },
  },
  { timestamps: true }
);

const RecurringBill =
  (models.RecurringBill as mongoose.Model<IRecurringBill> | undefined) ??
  mongoose.model<IRecurringBill>("RecurringBill", RecurringBillSchema);

export default RecurringBill;
