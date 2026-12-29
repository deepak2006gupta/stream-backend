import mongoose, { Schema } from "mongoose";

// Store one reaction per user and target, for both videos and comments.
const likeSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    targetModel: { type: String, enum: ["Video", "Comment"], required: true },
    targetId: { type: Schema.Types.ObjectId, refPath: "targetModel", required: true },
  },
  { timestamps: true },
);

// Prevent duplicate likes and support counting likes for a target.
likeSchema.index({ userId: 1, targetModel: 1, targetId: 1 }, { unique: true });
likeSchema.index({ targetModel: 1, targetId: 1 });

export const Like = mongoose.model("Like", likeSchema);
