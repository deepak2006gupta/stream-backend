import { Router } from "express";
import { changeLike, getLikeStatus } from "../controllers/like.controller.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";

const router = Router();

// Let signed-in users inspect, add, or remove their video likes.
router.get("/videos/:targetId", verifyJWT, getLikeStatus("Video"));
router.put("/videos/:targetId", verifyJWT, changeLike("Video", true));
router.delete("/videos/:targetId", verifyJWT, changeLike("Video", false));

// Provide the same operations for comments and replies.
router.get("/comments/:targetId", verifyJWT, getLikeStatus("Comment"));
router.put("/comments/:targetId", verifyJWT, changeLike("Comment", true));
router.delete("/comments/:targetId", verifyJWT, changeLike("Comment", false));

export default router;
