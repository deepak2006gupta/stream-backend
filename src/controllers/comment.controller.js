import mongoose from "mongoose";
import { Comment } from "../models/comment.model.js";
import { Like } from "../models/like.model.js";
import { Video } from "../models/video.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { withLikeCounts } from "../utils/likeCounts.js";

// Reject malformed IDs before comment and video queries reach MongoDB.
const validateObjectId = (id, label) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, `Invalid ${label} ID`);
  }
};

// Trim comment text and enforce the model's public input limits.
const getValidatedContent = (content) => {
  if (typeof content !== "string" || !content.trim()) {
    throw new ApiError(400, "Comment content is required");
  }

  const trimmedContent = content.trim();
  if (trimmedContent.length > 2000) {
    throw new ApiError(400, "Comment cannot exceed 2000 characters");
  }

  return trimmedContent;
};

// Ensure comment operations only expose comments on published videos.
const findPublishedVideo = async (videoId) => {
  const video = await Video.findOne({ _id: videoId, isPublished: true }).select("_id");
  if (!video) throw new ApiError(404, "Video not found");
  return video;
};

// Read a bounded page number and page size from list requests.
const getPagination = (query) => {
  const requestedPage = Number.parseInt(query.page, 10);
  const requestedLimit = Number.parseInt(query.limit, 10);

  return {
    page: Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1,
    limit: Number.isInteger(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, 50)
      : 20,
  };
};

// List top-level comments with their reply counts and author profiles.
const getVideoComments = asyncHandler(async (req, res) => {
  validateObjectId(req.params.videoId, "video");
  const video = await findPublishedVideo(req.params.videoId);
  const { page, limit } = getPagination(req.query);
  const filter = { videoId: video._id, parentCommentId: null };

  const [comments, totalComments] = await Promise.all([
    Comment.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("userId", "username fullname avatar")
      .lean(),
    Comment.countDocuments(filter),
  ]);

  const commentIds = comments.map((comment) => comment._id);
  const replyCounts = commentIds.length
    ? await Comment.aggregate([
        { $match: { parentCommentId: { $in: commentIds } } },
        { $group: { _id: "$parentCommentId", count: { $sum: 1 } } },
      ])
    : [];
  const replyCountByCommentId = new Map(
    replyCounts.map(({ _id, count }) => [_id.toString(), count]),
  );

  const commentsWithLikes = await withLikeCounts("Comment", comments);
  const commentsWithReplyCounts = commentsWithLikes.map((comment) => ({
    ...comment,
    replyCount: replyCountByCommentId.get(comment._id.toString()) || 0,
  }));

  return res.status(200).json(new ApiResponse(200, "Video comments retrieved", {
    comments: commentsWithReplyCounts,
    page,
    limit,
    totalComments,
    totalPages: Math.ceil(totalComments / limit),
  }));
});

// Create a top-level comment on a published video for the authenticated user.
const createVideoComment = asyncHandler(async (req, res) => {
  validateObjectId(req.params.videoId, "video");
  const video = await findPublishedVideo(req.params.videoId);
  const content = getValidatedContent(req.body?.content);

  const comment = await Comment.create({
    videoId: video._id,
    userId: req.user._id,
    content,
  });

  const populatedComment = await Comment.findById(comment._id)
    .populate("userId", "username fullname avatar");

  return res.status(201).json(new ApiResponse(201, "Comment created", {
    ...populatedComment.toObject(), likeCount: 0,
  }));
});

// List replies for a top-level comment in chronological order.
const getCommentReplies = asyncHandler(async (req, res) => {
  validateObjectId(req.params.commentId, "comment");
  const parentComment = await Comment.findById(req.params.commentId).select("videoId parentCommentId");
  if (!parentComment) throw new ApiError(404, "Comment not found");
  if (parentComment.parentCommentId) {
    throw new ApiError(400, "Replies can only be listed for a top-level comment");
  }

  await findPublishedVideo(parentComment.videoId);
  const { page, limit } = getPagination(req.query);
  const filter = { parentCommentId: parentComment._id };

  const [replies, totalReplies] = await Promise.all([
    Comment.find(filter)
      .sort({ createdAt: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("userId", "username fullname avatar")
      .lean(),
    Comment.countDocuments(filter),
  ]);

  const repliesWithLikes = await withLikeCounts("Comment", replies);
  return res.status(200).json(new ApiResponse(200, "Comment replies retrieved", {
    replies: repliesWithLikes,
    page,
    limit,
    totalReplies,
    totalPages: Math.ceil(totalReplies / limit),
  }));
});

// Create a one-level reply and keep it attached to its parent's video.
const createCommentReply = asyncHandler(async (req, res) => {
  validateObjectId(req.params.commentId, "comment");
  const parentComment = await Comment.findById(req.params.commentId)
    .select("videoId parentCommentId");
  if (!parentComment) throw new ApiError(404, "Comment not found");
  if (parentComment.parentCommentId) {
    throw new ApiError(400, "Replies can only be added to a top-level comment");
  }

  const video = await findPublishedVideo(parentComment.videoId);
  const content = getValidatedContent(req.body?.content);
  const reply = await Comment.create({
    videoId: video._id,
    userId: req.user._id,
    parentCommentId: parentComment._id,
    content,
  });

  const populatedReply = await Comment.findById(reply._id)
    .populate("userId", "username fullname avatar");

  return res.status(201).json(new ApiResponse(201, "Reply created", {
    ...populatedReply.toObject(), likeCount: 0,
  }));
});

// Allow authors to edit comment text while validating the stored content.
const updateComment = asyncHandler(async (req, res) => {
  validateObjectId(req.params.commentId, "comment");
  const content = getValidatedContent(req.body?.content);

  const comment = await Comment.findOneAndUpdate(
    { _id: req.params.commentId, userId: req.user._id },
    { $set: { content } },
    { returnDocument: "after", runValidators: true },
  ).populate("userId", "username fullname avatar");

  if (!comment) throw new ApiError(404, "Comment not found");

  const [commentWithLikes] = await withLikeCounts("Comment", [comment]);
  return res.status(200).json(new ApiResponse(200, "Comment updated", commentWithLikes));
});

// Allow authors to delete their comment and any direct replies in its thread.
const deleteComment = asyncHandler(async (req, res) => {
  validateObjectId(req.params.commentId, "comment");
  const comment = await Comment.findOne({
    _id: req.params.commentId,
    userId: req.user._id,
  }).select("_id");

  if (!comment) throw new ApiError(404, "Comment not found");

  const threadIds = await Comment.distinct("_id", {
    $or: [
      { _id: comment._id },
      { parentCommentId: comment._id },
    ],
  });
  const deleted = await Comment.deleteMany({ _id: { $in: threadIds } });
  await Like.deleteMany({ targetModel: "Comment", targetId: { $in: threadIds } });

  return res.status(200).json(new ApiResponse(200, "Comment thread deleted", {
    commentId: comment._id,
    deletedCount: deleted.deletedCount,
  }));
});

export {
  createCommentReply,
  createVideoComment,
  deleteComment,
  getCommentReplies,
  getVideoComments,
  updateComment,
};
