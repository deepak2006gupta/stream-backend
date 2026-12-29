import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { app } from "../src/app.js";
import { Comment } from "../src/models/comment.model.js";
import { Like } from "../src/models/like.model.js";
import { User } from "../src/models/user.model.js";
import { Video } from "../src/models/video.model.js";

let mongoServer;
let author;
let otherUser;
let authorToken;
let otherUserToken;
let publishedVideo;
let unpublishedVideo;

beforeAll(async () => {
  process.env.ACCESS_TOKEN_SECRET = "comment-test-access-secret";
  process.env.ACCESS_TOKEN_EXPIRY = "15m";
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Like.init();
});

beforeEach(async () => {
  author = await User.create({
    username: "comment-author",
    email: "comment-author@example.com",
    fullname: "Comment Author",
    avatar: "https://media.example.test/comment-author.jpg",
    password: "password123",
  });
  otherUser = await User.create({
    username: "comment-reader",
    email: "comment-reader@example.com",
    fullname: "Comment Reader",
    avatar: "https://media.example.test/comment-reader.jpg",
    password: "password123",
  });

  authorToken = author.generateAccessToken();
  otherUserToken = otherUser.generateAccessToken();

  publishedVideo = await Video.create({
    videoFile: "https://media.example.test/published.mp4",
    thumbnail: "https://media.example.test/published.jpg",
    title: "published comment video",
    description: "published video description",
    duration: 42,
    uploadedBy: author._id,
    isPublished: true,
  });
  unpublishedVideo = await Video.create({
    videoFile: "https://media.example.test/unpublished.mp4",
    thumbnail: "https://media.example.test/unpublished.jpg",
    title: "unpublished comment video",
    description: "unpublished video description",
    duration: 42,
    uploadedBy: author._id,
    isPublished: false,
  });
});

afterEach(async () => {
  await Promise.all([
    Like.deleteMany({}),
    Comment.deleteMany({}),
    Video.deleteMany({}),
    User.deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe("Comment routes", () => {
  it("tracks video and comment likes without duplicates", async () => {
    const comment = await Comment.create({
      videoId: publishedVideo._id,
      userId: author._id,
      content: "A comment to like",
    });
    const videoLikePath = `/api/v1/likes/videos/${publishedVideo._id}`;
    const commentLikePath = `/api/v1/likes/comments/${comment._id}`;
    const authorization = `Bearer ${otherUserToken}`;

    await request(app).put(videoLikePath).set("Authorization", authorization).expect(200);
    const repeatedLike = await request(app).put(videoLikePath).set("Authorization", authorization);
    expect(repeatedLike.body.data).toMatchObject({ liked: true, likeCount: 1 });

    await request(app).put(commentLikePath).set("Authorization", authorization).expect(200);
    const comments = await request(app).get(`/api/v1/videos/${publishedVideo._id}/comments`);
    expect(comments.body.data.comments[0].likeCount).toBe(1);
    const video = await request(app).get(`/api/v1/videos/${publishedVideo._id}`);
    expect(video.body.data.likeCount).toBe(1);

    const unlike = await request(app).delete(commentLikePath).set("Authorization", authorization);
    expect(unlike.body.data).toMatchObject({ liked: false, likeCount: 0 });
    const status = await request(app).get(videoLikePath).set("Authorization", authorization);
    expect(status.body.data).toMatchObject({ liked: true, likeCount: 1 });
  });
  it("creates and lists top-level comments on published videos", async () => {
    const unauthenticated = await request(app)
      .post(`/api/v1/videos/${publishedVideo._id}/comments`)
      .send({ content: "Not authorized" });
    expect(unauthenticated.status).toBe(401);

    const emptyContent = await request(app)
      .post(`/api/v1/videos/${publishedVideo._id}/comments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ content: "   " });
    expect(emptyContent.status).toBe(400);

    const createResponse = await request(app)
      .post(`/api/v1/videos/${publishedVideo._id}/comments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ content: "  Great video!  " });
    expect(createResponse.status).toBe(201);
    expect(createResponse.body.data.content).toBe("Great video!");
    expect(createResponse.body.data.userId.username).toBe("comment-author");

    const listResponse = await request(app)
      .get(`/api/v1/videos/${publishedVideo._id}/comments?page=1&limit=20`);
    expect(listResponse.status).toBe(200);
    expect(listResponse.body.data.comments).toHaveLength(1);
    expect(listResponse.body.data.comments[0].replyCount).toBe(0);
    expect(listResponse.body.data.totalComments).toBe(1);

    const unpublishedResponse = await request(app)
      .post(`/api/v1/videos/${unpublishedVideo._id}/comments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ content: "Hidden comment" });
    expect(unpublishedResponse.status).toBe(404);
  });

  it("creates, lists, edits, and deletes replies and comment threads", async () => {
    const commentResponse = await request(app)
      .post(`/api/v1/videos/${publishedVideo._id}/comments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ content: "Top-level comment" });
    const commentId = commentResponse.body.data._id;

    const replyResponse = await request(app)
      .post(`/api/v1/comments/${commentId}/replies`)
      .set("Authorization", `Bearer ${otherUserToken}`)
      .send({ content: "Helpful reply" });
    expect(replyResponse.status).toBe(201);
    const replyId = replyResponse.body.data._id;

    const repliesResponse = await request(app)
      .get(`/api/v1/comments/${commentId}/replies?page=1&limit=20`);
    expect(repliesResponse.status).toBe(200);
    expect(repliesResponse.body.data.replies).toHaveLength(1);
    expect(repliesResponse.body.data.replies[0].content).toBe("Helpful reply");
    expect(repliesResponse.body.data.replies[0].userId.username).toBe("comment-reader");

    const nestedReply = await request(app)
      .post(`/api/v1/comments/${replyId}/replies`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ content: "Nested replies are not allowed" });
    expect(nestedReply.status).toBe(400);

    const forbiddenEdit = await request(app)
      .patch(`/api/v1/comments/${commentId}`)
      .set("Authorization", `Bearer ${otherUserToken}`)
      .send({ content: "Changed by another user" });
    expect(forbiddenEdit.status).toBe(404);

    const updateResponse = await request(app)
      .patch(`/api/v1/comments/${commentId}`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ content: "Edited top-level comment" });
    expect(updateResponse.status).toBe(200);
    expect(updateResponse.body.data.content).toBe("Edited top-level comment");

    const topLevelCountBeforeDelete = await Comment.countDocuments({
      videoId: publishedVideo._id,
      parentCommentId: null,
    });
    expect(topLevelCountBeforeDelete).toBe(1);

    const deleteResponse = await request(app)
      .delete(`/api/v1/comments/${commentId}`)
      .set("Authorization", `Bearer ${authorToken}`);
    expect(deleteResponse.status).toBe(200);
    expect(deleteResponse.body.data.deletedCount).toBe(2);
    expect(await Comment.countDocuments()).toBe(0);

    const missingDelete = await request(app)
      .delete(`/api/v1/comments/${commentId}`)
      .set("Authorization", `Bearer ${authorToken}`);
    expect(missingDelete.status).toBe(404);
  });

  it("validates IDs and reports missing or invalid comment resources", async () => {
    const invalidVideo = await request(app)
      .post("/api/v1/videos/not-an-id/comments")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ content: "Invalid video" });
    expect(invalidVideo.status).toBe(400);

    const missingVideo = await request(app)
      .post(`/api/v1/videos/${new mongoose.Types.ObjectId()}/comments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ content: "Missing video" });
    expect(missingVideo.status).toBe(404);

    const invalidComment = await request(app)
      .get("/api/v1/comments/not-an-id/replies");
    expect(invalidComment.status).toBe(400);

    const missingComment = await request(app)
      .get(`/api/v1/comments/${new mongoose.Types.ObjectId()}/replies`);
    expect(missingComment.status).toBe(404);
  });
});
