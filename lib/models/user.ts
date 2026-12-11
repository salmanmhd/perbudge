import mongoose, { Schema, Document, models } from "mongoose";

export type BudgetMethod = "50-30-20" | "zero-based" | "custom";

export interface ICategoryBudget {
  category: string;
  limit: number;
}

/** A fixed monthly outflow the user plans for (rent, send home, groceries…). */
export interface IPlannedExpense {
  label: string;
  amount: number;
}

export interface IUser extends Document {
  clerkId: string;
  email: string;
  firstName?: string;
  lastName?: string;
  /** Legacy single overall monthly spend cap (kept for backward compat) */
  monthlyBudget?: number;
  /** Typical monthly take-home income, used for budget planning & AI */
  monthlyIncome?: number;
  budgetMethod?: BudgetMethod;
  categoryBudgets?: ICategoryBudget[];
  /** Month forecast: planned monthly outflows */
  plannedExpenses?: IPlannedExpense[];
  /** Month forecast: count dues I owe (payable) falling due this month */
  forecastIncludePayable?: boolean;
  /** Month forecast: count money owed to me (receivable) falling due this month */
  forecastIncludeReceivable?: boolean;
  /** Target % of income to save each month */
  savingsTargetPct?: number;
  /** Free-text goals the user is working toward, fed to the AI */
  financialGoals?: string;
  /** Whether the weekly AI email report is enabled */
  weeklyReportEnabled?: boolean;
  /** Daily spending insights pushed to the linked Telegram chat */
  telegramDailyInsights?: boolean;
  currency: string;
  telegramChatId?: number;
  telegramLinkToken?: string;
  /** Last bot confirmation that still carries inline buttons. */
  telegramLastActionMsgId?: number;
  /** Bot is waiting for a typed reply (e.g. a category name). */
  telegramPending?: { action: "cat_add" | "cat_rename"; slug?: string; at: Date };
  createdAt: Date;
  updatedAt: Date;
}

const CategoryBudgetSchema = new Schema<ICategoryBudget>(
  {
    category: { type: String, required: true },
    limit: { type: Number, required: true },
  },
  { _id: false }
);

const PlannedExpenseSchema = new Schema<IPlannedExpense>(
  {
    label: { type: String, required: true },
    amount: { type: Number, required: true },
  },
  { _id: false }
);

const UserSchema = new Schema<IUser>(
  {
    clerkId: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true },
    firstName: { type: String },
    lastName: { type: String },
    monthlyBudget: { type: Number },
    monthlyIncome: { type: Number },
    budgetMethod: {
      type: String,
      enum: ["50-30-20", "zero-based", "custom"],
      default: "50-30-20",
    },
    categoryBudgets: { type: [CategoryBudgetSchema], default: [] },
    savingsTargetPct: { type: Number, default: 20 },
    plannedExpenses: { type: [PlannedExpenseSchema], default: [] },
    forecastIncludePayable: { type: Boolean, default: true },
    forecastIncludeReceivable: { type: Boolean, default: false },
    financialGoals: { type: String },
    weeklyReportEnabled: { type: Boolean, default: true },
    telegramDailyInsights: { type: Boolean, default: true },
    currency: { type: String, default: "INR" },
    telegramChatId: { type: Number, unique: true, sparse: true },
    telegramLinkToken: { type: String, unique: true, sparse: true },
    telegramLastActionMsgId: { type: Number },
    telegramPending: {
      action: { type: String, enum: ["cat_add", "cat_rename"] },
      slug: { type: String },
      at: { type: Date },
    },
  },
  { timestamps: true }
);

const User = (models.User as mongoose.Model<IUser> | undefined) ?? mongoose.model<IUser>("User", UserSchema);

export default User;
