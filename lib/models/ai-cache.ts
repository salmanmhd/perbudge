import mongoose, { Schema, models } from "mongoose";

export interface IAiCache {
  userId: mongoose.Types.ObjectId;
  /** Which feature this answer belongs to; one is kept per user and kind. */
  kind: string;
  /** Hash of everything sent to the model. */
  hash: string;
  data: unknown;
}

const AiCacheSchema = new Schema<IAiCache>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, required: true },
    hash: { type: String, required: true },
    data: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true }
);

AiCacheSchema.index({ userId: 1, kind: 1 }, { unique: true });

const AiCache =
  (models.AiCache as mongoose.Model<IAiCache> | undefined) ?? mongoose.model<IAiCache>("AiCache", AiCacheSchema);

export default AiCache;
