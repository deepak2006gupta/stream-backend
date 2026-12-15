import mongoose from "mongoose";
import { Subscription } from "../models/subscription.model.js";
import { User } from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// Validate channel IDs before using them in MongoDB queries.
const validateChannelId = (channelId) => {
  if (!mongoose.isValidObjectId(channelId)) {
    throw new ApiError(400, "Invalid channel ID");
  }
};

// Confirm the target account exists before changing a subscription.
const findChannel = async (channelId) => {
  const channel = await User.findById(channelId).select("_id");
  if (!channel) throw new ApiError(404, "Channel not found");
  return channel;
};

// Subscribe the authenticated user to a different existing channel.
const subscribeToChannel = asyncHandler(async (req, res) => {
  validateChannelId(req.params.channelId);
  const channel = await findChannel(req.params.channelId);

  if (req.user._id.equals(channel._id)) {
    throw new ApiError(400, "You cannot subscribe to your own channel");
  }

  const existingSubscription = await Subscription.exists({
    subscriberId: req.user._id,
    channelId: channel._id,
  });
  if (existingSubscription) {
    throw new ApiError(409, "Already subscribed to this channel");
  }

  const subscription = await Subscription.create({
    subscriberId: req.user._id,
    channelId: channel._id,
  });

  return res.status(201).json(new ApiResponse(201, "Subscribed to channel", {
    subscriptionId: subscription._id,
    channelId: channel._id,
    subscribed: true,
  }));
});

// Unsubscribe the authenticated user without affecting other subscribers.
const unsubscribeFromChannel = asyncHandler(async (req, res) => {
  validateChannelId(req.params.channelId);
  const channel = await findChannel(req.params.channelId);

  await Subscription.findOneAndDelete({
    subscriberId: req.user._id,
    channelId: channel._id,
  });

  return res.status(200).json(new ApiResponse(200, "Unsubscribed from channel", {
    channelId: channel._id,
    subscribed: false,
  }));
});

// Return the public subscriber count without exposing subscriber identities.
const getChannelSubscriptionSummary = asyncHandler(async (req, res) => {
  validateChannelId(req.params.channelId);
  const channel = await findChannel(req.params.channelId);
  const subscriberCount = await Subscription.countDocuments({ channelId: channel._id });

  return res.status(200).json(new ApiResponse(200, "Channel subscription summary", {
    channelId: channel._id,
    subscriberCount,
  }));
});

// Return the authenticated user's subscription state and the channel's count.
const getSubscriptionStatus = asyncHandler(async (req, res) => {
  validateChannelId(req.params.channelId);
  const channel = await findChannel(req.params.channelId);

  const [subscription, subscriberCount] = await Promise.all([
    Subscription.exists({ subscriberId: req.user._id, channelId: channel._id }),
    Subscription.countDocuments({ channelId: channel._id }),
  ]);

  return res.status(200).json(new ApiResponse(200, "Subscription status retrieved", {
    channelId: channel._id,
    subscribed: Boolean(subscription),
    subscriberCount,
  }));
});

// List channels followed by the authenticated user with their subscription dates.
const getSubscribedChannels = asyncHandler(async (req, res) => {
  const subscriptions = await Subscription.find({ subscriberId: req.user._id })
    .sort({ createdAt: -1 })
    .populate("channelId", "username fullname avatar coverImage")
    .lean();

  const channels = subscriptions
    .filter((subscription) => subscription.channelId)
    .map(({ channelId, createdAt }) => ({
      ...channelId,
      subscribedAt: createdAt,
    }));

  return res.status(200).json(new ApiResponse(200, "Subscribed channels retrieved", channels));
});

export {
  getChannelSubscriptionSummary,
  getSubscribedChannels,
  getSubscriptionStatus,
  subscribeToChannel,
  unsubscribeFromChannel,
};
