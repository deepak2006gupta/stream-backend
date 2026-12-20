import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";

vi.mock("../src/utils/FileUpload.js", async () => {
  const fsModule = await import("node:fs");
  return {
    uploadToCloudinary: vi.fn(async (filePath) => filePath.endsWith(".mp4")
      ? {
          secure_url: "https://media.example.test/video.mp4",
          public_id: "videos/video-1",
          duration: 42,
        }
      : {
          secure_url: "https://media.example.test/thumbnail.jpg",
          public_id: "thumbnails/thumbnail-1",
        }),
    deleteFromCloudinary: vi.fn(async () => ({ result: "ok" })),
    deleteLocalFile: vi.fn((filePath) => {
      if (filePath && fsModule.existsSync(filePath)) {
        fsModule.unlinkSync(filePath);
      }
    }),
  };
});

import { app } from "../src/app.js";
import { User } from "../src/models/user.model.js";
import { Video } from "../src/models/video.model.js";
import { deleteFromCloudinary } from "../src/utils/FileUpload.js";

let mongoServer;
let owner;
let ownerToken;

beforeAll(async () => {
  process.env.ACCESS_TOKEN_SECRET = "video-test-access-secret";
  process.env.ACCESS_TOKEN_EXPIRY = "15m";
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterEach(async () => {
  await Promise.all([Video.deleteMany({}), User.deleteMany({})]);
  vi.clearAllMocks();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe("Video routes", () => {
  beforeEach(async () => {
    owner = await User.create({
      username: "video-owner",
      email: "owner@example.com",
      fullname: "Video Owner",
      avatar: "https://media.example.test/avatar.jpg",
      password: "password123",
    });
    ownerToken = owner.generateAccessToken();
  });

  it("uploads, browses, views, updates, and deletes an owned video", async () => {
    const uploadResponse = await request(app)
      .post("/api/v1/videos")
      .set("Authorization", `Bearer ${ownerToken}`)
      .field("title", "First Video")
      .field("description", "A test video")
      .attach("videoFile", Buffer.from("video bytes"), {
        filename: "video.mp4",
        contentType: "video/mp4",
      })
      .attach("thumbnail", Buffer.from("image bytes"), {
        filename: "thumbnail.jpg",
        contentType: "image/jpeg",
      });

    expect(uploadResponse.status).toBe(201);
    expect(uploadResponse.body.data.title).toBe("first video");
    expect(uploadResponse.body.data.duration).toBe(42);
    const videoId = uploadResponse.body.data._id;

    const listResponse = await request(app)
      .get("/api/v1/videos?q=first&page=1&limit=1");
    expect(listResponse.status).toBe(200);
    expect(listResponse.body.data.totalVideos).toBe(1);
    expect(listResponse.body.data.videos[0].uploadedBy.username).toBe("video-owner");

    const channelResponse = await request(app)
      .get(`/api/v1/videos/user/${owner._id}`);
    expect(channelResponse.status).toBe(200);
    expect(channelResponse.body.data).toHaveLength(1);

    const viewResponse = await request(app)
      .get(`/api/v1/videos/${videoId}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(viewResponse.status).toBe(200);
    expect(viewResponse.body.data.views).toBe(1);

    const watchHistory = await User.findById(owner._id).select("watchHistory");
    expect(watchHistory.watchHistory.map((id) => id.toString())).toEqual([videoId]);

    const duplicateWatch = await request(app)
      .post(`/api/v1/users/watch-history/${videoId}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(duplicateWatch.status).toBe(200);

    const historyResponse = await request(app)
      .get("/api/v1/users/watch-history?page=1&limit=1")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(historyResponse.status).toBe(200);
    expect(historyResponse.body.data.videos).toHaveLength(1);
    expect(historyResponse.body.data.videos[0]._id).toBe(videoId);

    const removeHistoryResponse = await request(app)
      .delete(`/api/v1/users/watch-history/${videoId}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(removeHistoryResponse.status).toBe(200);

    await request(app)
      .post(`/api/v1/users/watch-history/${videoId}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    const clearHistoryResponse = await request(app)
      .delete("/api/v1/users/watch-history")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(clearHistoryResponse.status).toBe(200);

    const clearedHistory = await User.findById(owner._id).select("watchHistory");
    expect(clearedHistory.watchHistory).toHaveLength(0);

    const unauthorizedUpdate = await request(app)
      .patch(`/api/v1/videos/${videoId}`)
      .send({ title: "Changed" });
    expect(unauthorizedUpdate.status).toBe(401);

    const otherOwner = await User.create({
      username: "another-owner",
      email: "another@example.com",
      fullname: "Another Owner",
      avatar: "https://media.example.test/another-avatar.jpg",
      password: "password123",
    });
    const otherOwnerToken = otherOwner.generateAccessToken();
    const forbiddenUpdate = await request(app)
      .patch(`/api/v1/videos/${videoId}`)
      .set("Authorization", `Bearer ${otherOwnerToken}`)
      .send({ title: "Changed by another owner" });
    expect(forbiddenUpdate.status).toBe(404);

    const updateResponse = await request(app)
      .patch(`/api/v1/videos/${videoId}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ title: "Renamed video", isPublished: false });
    expect(updateResponse.status).toBe(200);
    expect(updateResponse.body.data.title).toBe("renamed video");

    const hiddenVideoResponse = await request(app).get(`/api/v1/videos/${videoId}`);
    expect(hiddenVideoResponse.status).toBe(404);

    const deleteResponse = await request(app)
      .delete(`/api/v1/videos/${videoId}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(deleteResponse.status).toBe(200);
    expect(deleteFromCloudinary).toHaveBeenCalledTimes(2);
    expect(await Video.countDocuments()).toBe(0);
  });

  it("keeps only the 100 most recently watched videos", async () => {
    const videos = await Video.insertMany(Array.from({ length: 101 }, (_, index) => ({
      videoFile: `https://media.example.test/video-${index}.mp4`,
      thumbnail: `https://media.example.test/thumbnail-${index}.jpg`,
      title: `video ${index}`,
      description: `description ${index}`,
      duration: 30,
      uploadedBy: owner._id,
    })));

    // Record every view in order to verify the configured history cap and recency.
    for (const video of videos) {
      const response = await request(app)
        .post(`/api/v1/users/watch-history/${video._id}`)
        .set("Authorization", `Bearer ${ownerToken}`);
      expect(response.status).toBe(200);
    }

    const savedUser = await User.findById(owner._id).select("watchHistory");
    expect(savedUser.watchHistory).toHaveLength(100);
    expect(savedUser.watchHistory[0].toString()).toBe(videos[100]._id.toString());
    expect(savedUser.watchHistory[99].toString()).toBe(videos[1]._id.toString());
  });
});
