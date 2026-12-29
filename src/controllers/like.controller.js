import mongoose from "mongoose";
import { Comment } from "../models/comment.model.js";
import { Like } from "../models/like.model.js";
import { Video } from "../models/video.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// Resolve likes only for videos and comments on published videos.
const requireLikeTarget = async (targetModel, targetId) => {
  if (!mongoose.isValidObjectId(targetId)) throw new ApiError(400, "Invalid target ID");

  if (targetModel === "Video") {
    const video = await Video.exists({ _id: targetId, isPublished: true });
    if (!video) throw new ApiError(404, "Video not found");
  } else {
    const comment = await Comment.findById(targetId).select("videoId");
    if (!comment || !(await Video.exists({ _id: comment.videoId, isPublished: true }))) {
      throw new ApiError(404, "Comment not found");
    }
  }
};

// Return the current user's reaction and the target's total count.
const sendLikeStatus = async (res, userId, targetModel, targetId) => {
  const target = { targetModel, targetId };
  const [like, likeCount] = await Promise.all([
    Like.exists({ ...target, userId }),
    Like.countDocuments(target),
  ]);

  return res.status(200).json(new ApiResponse(200, "Like status retrieved", {
    targetId,
    liked: Boolean(like),
    likeCount,
  }));
};

// Create or remove a like using the same operations for both target types.
const changeLike = (targetModel, shouldLike) => asyncHandler(async (req, res) => {
  const { targetId } = req.params;
  await requireLikeTarget(targetModel, targetId);
  const filter = { userId: req.user._id, targetModel, targetId };

  if (shouldLike) {
    try {
      await Like.updateOne(filter, { $setOnInsert: filter }, { upsert: true });
    } catch (error) {
      // Concurrent requests may both try to insert the same like.
      if (error.code !== 11000) throw error;
    }
  } else {
    await Like.deleteOne(filter);
  }

  return sendLikeStatus(res, req.user._id, targetModel, targetId);
});

// Read the signed-in user's like state without changing it.
const getLikeStatus = (targetModel) => asyncHandler(async (req, res) => {
  const { targetId } = req.params;
  await requireLikeTarget(targetModel, targetId);
  return sendLikeStatus(res, req.user._id, targetModel, targetId);
});

export { changeLike, getLikeStatus };
