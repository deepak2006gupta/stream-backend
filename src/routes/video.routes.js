import { Router } from "express";
import { createVideoComment, getVideoComments } from "../controllers/comment.controller.js";
import {
  deleteVideo,
  getVideoById,
  getVideos,
  getUserVideos,
  publishVideo,
  updateVideo,
} from "../controllers/video.controller.js";
import { optionalJWT, verifyJWT } from "../middlewares/auth.middleware.js";
import { upload } from "../middlewares/multer.middleware.js";

const router = Router();

// Require authentication before accepting video data from the client.
router.post(
  "/",
  verifyJWT,
  upload.fields([
    { name: "videoFile", maxCount: 1 },
    { name: "thumbnail", maxCount: 1 },
  ]),
  publishVideo,
);

// Expose public browsing, channel listing, and individual video views.
router.get("/", getVideos);
router.get("/user/:userId", getUserVideos);
router.get("/:videoId/comments", getVideoComments);
router.post("/:videoId/comments", verifyJWT, createVideoComment);
router.get("/:videoId", optionalJWT, getVideoById);

// Limit updates and deletion to authenticated video owners.
router.patch("/:videoId", verifyJWT, updateVideo);
router.delete("/:videoId", verifyJWT, deleteVideo);

export default router;
