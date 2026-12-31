import { Subscription } from "../models/subscription.model.js";
import { User } from "../models/user.model.js";
import { Video } from "../models/video.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { withLikeCounts } from "../utils/likeCounts.js";

const publicChannelFields = "username fullname avatar coverImage channelDescription createdAt";

// Return the same public fields for profiles and search results.
const toChannelProfile = (channel) => ({
  _id: channel._id,
  username: channel.username,
  fullname: channel.fullname,
  avatar: channel.avatar,
  coverImage: channel.coverImage || "",
  description: channel.channelDescription || "",
  createdAt: channel.createdAt,
});

// Keep page sizes bounded for channel search and video listings.
const getPagination = (query) => {
  const page = Number.parseInt(query.page, 10);
  const limit = Number.parseInt(query.limit, 10);
  return {
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    limit: Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 50) : 20,
  };
};

// Resolve channel pages by their normalized username.
const findChannel = async (username) => {
  const channel = await User.findOne({ username: username.trim().toLowerCase() })
    .select(publicChannelFields).lean();
  if (!channel) throw new ApiError(404, "Channel not found");
  return channel;
};

// Search public channels by username or display name.
const searchChannels = asyncHandler(async (req, res) => {
  const { page, limit } = getPagination(req.query);
  const search = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (search.length > 100) throw new ApiError(400, "Search cannot exceed 100 characters");

  const filter = {};
  if (search) {
    const pattern = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { username: { $regex: pattern, $options: "i" } },
      { fullname: { $regex: pattern, $options: "i" } },
    ];
  }

  const [channels, totalChannels] = await Promise.all([
    User.find(filter).select(publicChannelFields).sort({ username: 1 })
      .skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);

  return res.status(200).json(new ApiResponse(200, "Channels retrieved", {
    channels: channels.map(toChannelProfile), page, limit, totalChannels,
    totalPages: Math.ceil(totalChannels / limit),
  }));
});

// Include current subscriber and published-video totals on the channel page.
const getChannelProfile = asyncHandler(async (req, res) => {
  const channel = await findChannel(req.params.username);
  const [subscriberCount, videoCount] = await Promise.all([
    Subscription.countDocuments({ channelId: channel._id }),
    Video.countDocuments({ uploadedBy: channel._id, isPublished: true }),
  ]);

  return res.status(200).json(new ApiResponse(200, "Channel retrieved", {
    ...toChannelProfile(channel), subscriberCount, videoCount,
  }));
});

// Return a channel's published videos with their like counts.
const getChannelVideos = asyncHandler(async (req, res) => {
  const channel = await findChannel(req.params.username);
  const { page, limit } = getPagination(req.query);
  const filter = { uploadedBy: channel._id, isPublished: true };
  const [videos, totalVideos] = await Promise.all([
    Video.find(filter).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit).lean(),
    Video.countDocuments(filter),
  ]);

  return res.status(200).json(new ApiResponse(200, "Channel videos retrieved", {
    videos: await withLikeCounts("Video", videos), page, limit, totalVideos,
    totalPages: Math.ceil(totalVideos / limit),
  }));
});

// Update the signed-in user's channel description and display name.
const updateChannelProfile = asyncHandler(async (req, res) => {
  const { fullname, description } = req.body || {};
  const updates = {};
  if (fullname !== undefined) {
    if (typeof fullname !== "string" || !fullname.trim() || fullname.trim().length > 100) {
      throw new ApiError(400, "Full name must contain 1 to 100 characters");
    }
    updates.fullname = fullname.trim();
  }
  if (description !== undefined) {
    if (typeof description !== "string" || description.trim().length > 1000) {
      throw new ApiError(400, "Description must be a string of up to 1000 characters");
    }
    updates.channelDescription = description.trim();
  }
  if (!Object.keys(updates).length) throw new ApiError(400, "Provide a name or description");

  const channel = await User.findByIdAndUpdate(req.user._id, { $set: updates }, {
    returnDocument: "after", runValidators: true,
  }).select(publicChannelFields).lean();
  if (!channel) throw new ApiError(404, "Channel not found");

  return res.status(200).json(new ApiResponse(200, "Channel updated", toChannelProfile(channel)));
});

export { searchChannels, getChannelProfile, getChannelVideos, updateChannelProfile };
