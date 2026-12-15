import { Router } from "express";
import {
  getChannelSubscriptionSummary,
  getSubscribedChannels,
  getSubscriptionStatus,
  subscribeToChannel,
  unsubscribeFromChannel,
} from "../controllers/subscription.controller.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";

const router = Router();

// Keep the user's own subscriptions and status behind authentication.
router.get("/subscribed", verifyJWT, getSubscribedChannels);
router.get("/status/:channelId", verifyJWT, getSubscriptionStatus);

// Expose only aggregate subscriber counts to public channel visitors.
router.get("/channel/:channelId", getChannelSubscriptionSummary);

// Allow signed-in users to follow or unfollow a channel by its user ID.
router.post("/:channelId", verifyJWT, subscribeToChannel);
router.delete("/:channelId", verifyJWT, unsubscribeFromChannel);

export default router;
