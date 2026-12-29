import mongoose from "mongoose";
import { Comment } from "../models/comment.model.js";
import { Like } from "../models/like.model.js";
import { Video } from "../models/video.model.js";
import { User } from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { withLikeCounts } from "../utils/likeCounts.js";
import {
  deleteFromCloudinary,
  deleteLocalFile,
  uploadToCloudinary,
} from "../utils/FileUpload.js";
import { recordVideoInWatchHistory } from "./watchHistory.controller.js";

// Clean up uploaded temporary files when validation or persistence fails.
const cleanUploadedFiles = (files = []) => {
  for (const file of files) {
    if (file?.path) deleteLocalFile(file.path);
  }
};

// Validate route IDs before passing them to Mongoose queries.
const requireVideoId = (videoId) => {
  if (!mongoose.isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid video ID");
  }
};

// Upload a video and thumbnail, then save the Cloudinary asset references.
const publishVideo = asyncHandler(async (req, res) => {
  const videoFile = req.files?.videoFile?.[0];
  const thumbnailFile = req.files?.thumbnail?.[0];
  const { title, description } = req.body;
  let uploadedVideo;
  let uploadedThumbnail;
  let videoSaved = false;

  try {
    if (!videoFile || !thumbnailFile) {
      throw new ApiError(400, "Video file and thumbnail are required");
    }

    if (typeof title !== "string" || !title.trim()
      || typeof description !== "string" || !description.trim()) {
      throw new ApiError(400, "Title and description are required");
    }

    uploadedVideo = await uploadToCloudinary(videoFile.path);
    if (!uploadedVideo?.secure_url || !Number.isFinite(uploadedVideo.duration)) {
      throw new ApiError(502, "Video upload did not return a valid URL and duration");
    }

    uploadedThumbnail = await uploadToCloudinary(thumbnailFile.path);
    if (!uploadedThumbnail?.secure_url) {
      throw new ApiError(502, "Thumbnail upload did not return a valid URL");
    }

    const video = await Video.create({
      videoFile: uploadedVideo.secure_url,
      videoPublicId: uploadedVideo.public_id,
      thumbnail: uploadedThumbnail.secure_url,
      thumbnailPublicId: uploadedThumbnail.public_id,
      title: title.trim(),
      description: description.trim(),
      duration: uploadedVideo.duration,
      uploadedBy: req.user._id,
    });
    videoSaved = true;

    return res.status(201).json(
      new ApiResponse(201, "Video uploaded successfully", { ...video.toObject(), likeCount: 0 }),
    );
  } finally {
    // Remove Cloudinary assets created by an upload that did not save its record.
    if (!videoSaved) {
      await Promise.allSettled([
        deleteFromCloudinary(uploadedVideo?.public_id, "video"),
        deleteFromCloudinary(uploadedThumbnail?.public_id, "image"),
      ]);
    }
    cleanUploadedFiles([videoFile, thumbnailFile]);
  }
});

// List published videos with bounded pagination and optional text search.
const getVideos = asyncHandler(async (req, res) => {
  const requestedPage = Number.parseInt(req.query.page, 10);
  const requestedLimit = Number.parseInt(req.query.limit, 10);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const limit = Number.isInteger(requestedLimit) && requestedLimit > 0
    ? Math.min(requestedLimit, 50)
    : 12;
  const filter = { isPublished: true };
  const search = typeof req.query.q === "string" ? req.query.q.trim() : "";

  if (search) {
    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { title: { $regex: escapedSearch, $options: "i" } },
      { description: { $regex: escapedSearch, $options: "i" } },
    ];
  }

  const [videos, totalVideos] = await Promise.all([
    Video.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("uploadedBy", "username fullname avatar"),
    Video.countDocuments(filter),
  ]);

  const videosWithLikes = await withLikeCounts("Video", videos);
  return res.status(200).json(new ApiResponse(200, "Videos retrieved", {
    videos: videosWithLikes,
    page,
    limit,
    totalVideos,
    totalPages: Math.ceil(totalVideos / limit),
  }));
});

// Retrieve one published video and increment its view count.
const getVideoById = asyncHandler(async (req, res) => {
  requireVideoId(req.params.videoId);

  const video = await Video.findOneAndUpdate(
    { _id: req.params.videoId, isPublished: true },
    { $inc: { views: 1 } },
    { returnDocument: "after" },
  ).populate("uploadedBy", "username fullname avatar");

  if (!video) throw new ApiError(404, "Video not found");

  // Record the view in recent history only when the reader is signed in.
  if (req.user) await recordVideoInWatchHistory(req.user._id, video._id);

  const [commentCount, likeCount] = await Promise.all([
    Comment.countDocuments({ videoId: video._id }),
    Like.countDocuments({ targetModel: "Video", targetId: video._id }),
  ]);
  const videoDetails = video.toObject();
  videoDetails.commentCount = commentCount;
  videoDetails.likeCount = likeCount;

  return res.status(200).json(new ApiResponse(200, "Video retrieved", videoDetails));
});

// Allow the uploader to update only supported video metadata fields.
const updateVideo = asyncHandler(async (req, res) => {
  requireVideoId(req.params.videoId);
  const body = req.body || {};
  const updates = {};

  for (const field of ["title", "description"]) {
    if (body[field] !== undefined) {
      if (typeof body[field] !== "string" || !body[field].trim()) {
        throw new ApiError(400, `${field} must be a non-empty string`);
      }
      updates[field] = body[field].trim();
    }
  }

  if (body.isPublished !== undefined) {
    if (typeof body.isPublished !== "boolean") {
      throw new ApiError(400, "isPublished must be a boolean");
    }
    updates.isPublished = body.isPublished;
  }

  if (Object.keys(updates).length === 0) {
    throw new ApiError(400, "At least one video field must be provided");
  }

  const video = await Video.findOneAndUpdate(
    { _id: req.params.videoId, uploadedBy: req.user._id },
    { $set: updates },
    { returnDocument: "after", runValidators: true },
  );

  if (!video) throw new ApiError(404, "Video not found");

  const [videoWithLikes] = await withLikeCounts("Video", [video]);
  return res.status(200).json(new ApiResponse(200, "Video updated", videoWithLikes));
});

// Delete an owned video record and clean up its stored Cloudinary assets.
const deleteVideo = asyncHandler(async (req, res) => {
  requireVideoId(req.params.videoId);
  const video = await Video.findOneAndDelete({
    _id: req.params.videoId,
    uploadedBy: req.user._id,
  });

  if (!video) throw new ApiError(404, "Video not found");

  // Remove likes attached to the deleted video and its comments.
  const commentIds = await Comment.distinct("_id", { videoId: video._id });
  await Promise.all([
    Like.deleteMany({ targetModel: "Video", targetId: video._id }),
    Like.deleteMany({ targetModel: "Comment", targetId: { $in: commentIds } }),
  ]);

  const cleanupResults = await Promise.allSettled([
    deleteFromCloudinary(video.videoPublicId, "video"),
    deleteFromCloudinary(video.thumbnailPublicId, "image"),
  ]);

  for (const result of cleanupResults) {
    if (result.status === "rejected") {
      console.error("Cloudinary asset cleanup failed:", result.reason?.message || result.reason);
    }
  }

  return res.status(200).json(new ApiResponse(200, "Video deleted", { videoId: video._id }));
});

// List only published videos for a channel after validating that the user exists.
const getUserVideos = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.userId)) {
    throw new ApiError(400, "Invalid user ID");
  }

  const user = await User.findById(req.params.userId).select("_id");
  if (!user) throw new ApiError(404, "User not found");

  const videos = await Video.find({ uploadedBy: user._id, isPublished: true })
    .sort({ createdAt: -1 })
    .populate("uploadedBy", "username fullname avatar");

  const videosWithLikes = await withLikeCounts("Video", videos);
  return res.status(200).json(new ApiResponse(200, "Channel videos retrieved", videosWithLikes));
});

export { publishVideo, getVideos, getVideoById, updateVideo, deleteVideo, getUserVideos };
