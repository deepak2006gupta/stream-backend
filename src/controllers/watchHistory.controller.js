import mongoose from "mongoose";
import { User } from "../models/user.model.js";
import { Video } from "../models/video.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { withLikeCounts } from "../utils/likeCounts.js";

const MAX_WATCH_HISTORY_ITEMS = 100;

// Reject malformed video IDs before history operations reach MongoDB.
const validateVideoId = (videoId) => {
  if (!mongoose.isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid video ID");
  }
};

// Move a video to the front of history atomically and cap stored history size.
const addVideoToUserHistory = async (userId, videoId) => {
  const videoObjectId = new mongoose.Types.ObjectId(videoId);

  const result = await User.updateOne(
    { _id: userId },
    [
      {
        $set: {
          watchHistory: {
            $slice: [
              {
                $concatArrays: [
                  [videoObjectId],
                  {
                    $filter: {
                      input: { $ifNull: ["$watchHistory", []] },
                      as: "watchedVideoId",
                      cond: { $ne: ["$$watchedVideoId", videoObjectId] },
                    },
                  },
                ],
              },
              MAX_WATCH_HISTORY_ITEMS,
            ],
          },
        },
      },
    ],
    { updatePipeline: true },
  );

  if (result.matchedCount === 0) throw new ApiError(404, "User not found");
};

// Record a video after the caller has confirmed it is published and viewable.
const recordVideoInWatchHistory = async (userId, videoId) => {
  await addVideoToUserHistory(userId, videoId);
};

// Record an explicit watch event for a published video.
const recordWatchHistory = asyncHandler(async (req, res) => {
  validateVideoId(req.params.videoId);
  const video = await Video.findOne({
    _id: req.params.videoId,
    isPublished: true,
  }).select("_id");

  if (!video) throw new ApiError(404, "Video not found");

  await addVideoToUserHistory(req.user._id, video._id);

  return res.status(200).json(new ApiResponse(200, "Watch history updated", {
    videoId: video._id,
  }));
});

// Return recent watch history with populated video and uploader details.
const getWatchHistory = asyncHandler(async (req, res) => {
  const requestedPage = Number.parseInt(req.query.page, 10);
  const requestedLimit = Number.parseInt(req.query.limit, 10);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const limit = Number.isInteger(requestedLimit) && requestedLimit > 0
    ? Math.min(requestedLimit, 50)
    : 20;

  const user = await User.findById(req.user._id)
    .select("watchHistory")
    .populate({
      path: "watchHistory",
      match: { isPublished: true },
      select: "videoFile thumbnail title description duration views uploadedBy createdAt",
      populate: {
        path: "uploadedBy",
        select: "username fullname avatar",
      },
    })
    .lean();

  if (!user) throw new ApiError(404, "User not found");

  const videos = (user.watchHistory || []).filter(Boolean);
  const startIndex = (page - 1) * limit;
  const videosWithLikes = await withLikeCounts("Video", videos.slice(startIndex, startIndex + limit));

  return res.status(200).json(new ApiResponse(200, "Watch history retrieved", {
    videos: videosWithLikes,
    page,
    limit,
    totalVideos: videos.length,
    totalPages: Math.ceil(videos.length / limit),
  }));
});

// Remove one video from the authenticated user's history.
const removeVideoFromWatchHistory = asyncHandler(async (req, res) => {
  validateVideoId(req.params.videoId);
  await User.updateOne(
    { _id: req.user._id },
    { $pull: { watchHistory: new mongoose.Types.ObjectId(req.params.videoId) } },
  );

  return res.status(200).json(new ApiResponse(200, "Video removed from watch history", {
    videoId: req.params.videoId,
  }));
});

// Clear every stored watch-history entry for the authenticated user.
const clearWatchHistory = asyncHandler(async (req, res) => {
  await User.updateOne(
    { _id: req.user._id },
    { $set: { watchHistory: [] } },
  );

  return res.status(200).json(new ApiResponse(200, "Watch history cleared", {}));
});

export {
  clearWatchHistory,
  getWatchHistory,
  recordVideoInWatchHistory,
  recordWatchHistory,
  removeVideoFromWatchHistory,
};
