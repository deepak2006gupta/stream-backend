import mongoose, { Schema } from "mongoose";

// Store top-level comments and replies in one collection linked to a video and author.
const commentSchema = new Schema(
  {
    videoId: {
      type: Schema.Types.ObjectId,
      ref: "Video",
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    parentCommentId: {
      type: Schema.Types.ObjectId,
      ref: "Comment",
      default: null,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      minlength: [1, "Comment cannot be empty"],
      maxlength: [2000, "Comment cannot exceed 2000 characters"],
    },
  },
  { timestamps: true },
);

// Support listing a video's top-level comments and replies in newest-first order.
commentSchema.index({ videoId: 1, parentCommentId: 1, createdAt: -1 });

// Support fetching a user's comments in newest-first order.
commentSchema.index({ userId: 1, createdAt: -1 });

export const Comment = mongoose.model("Comment", commentSchema);
