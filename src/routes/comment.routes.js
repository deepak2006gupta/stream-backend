import { Router } from "express";
import {
  createCommentReply,
  deleteComment,
  getCommentReplies,
  updateComment,
} from "../controllers/comment.controller.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";

const router = Router();

// List replies publicly while requiring authentication to create one.
router.get("/:commentId/replies", getCommentReplies);
router.post("/:commentId/replies", verifyJWT, createCommentReply);

// Restrict edits and thread deletion to the comment author.
router.patch("/:commentId", verifyJWT, updateComment);
router.delete("/:commentId", verifyJWT, deleteComment);

export default router;
