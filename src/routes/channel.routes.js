import { Router } from "express";
import {
  getChannelProfile, getChannelVideos, searchChannels, updateChannelProfile,
} from "../controllers/channel.controller.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";

const router = Router();

// Keep the current user's profile update separate from public username lookups.
router.patch("/me", verifyJWT, updateChannelProfile);
router.get("/", searchChannels);
router.get("/:username/videos", getChannelVideos);
router.get("/:username", getChannelProfile);

export default router;
