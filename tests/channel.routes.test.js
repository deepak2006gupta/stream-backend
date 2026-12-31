import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { app } from "../src/app.js";
import { Subscription } from "../src/models/subscription.model.js";
import { User } from "../src/models/user.model.js";
import { Video } from "../src/models/video.model.js";

let mongoServer;
let channel;
let follower;
let token;

beforeAll(async () => {
  process.env.ACCESS_TOKEN_SECRET = "channel-test-access-secret";
  process.env.ACCESS_TOKEN_EXPIRY = "15m";
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

beforeEach(async () => {
  channel = await User.create({
    username: "film-maker", fullname: "Film Maker", email: "film@example.com",
    avatar: "https://media.example.test/avatar.jpg", password: "password123",
  });
  follower = await User.create({
    username: "viewer", fullname: "Viewer", email: "viewer@example.com",
    avatar: "https://media.example.test/viewer.jpg", password: "password123",
  });
  token = channel.generateAccessToken();
  await Subscription.create({ subscriberId: follower._id, channelId: channel._id });
  await Video.create({
    videoFile: "https://media.example.test/video.mp4", thumbnail: "https://media.example.test/thumb.jpg",
    title: "Film one", description: "A film", duration: 30, uploadedBy: channel._id,
  });
});

afterEach(async () => {
  await Promise.all([Subscription.deleteMany({}), Video.deleteMany({}), User.deleteMany({})]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe("Channel profiles", () => {
  it("returns public profiles, search results, and published videos", async () => {
    const profile = await request(app).get("/api/v1/channels/FILM-MAKER");
    expect(profile.status).toBe(200);
    expect(profile.body.data).toMatchObject({ username: "film-maker", subscriberCount: 1, videoCount: 1 });
    expect(profile.body.data.email).toBeUndefined();

    const search = await request(app).get("/api/v1/channels?q=film");
    expect(search.body.data.channels).toHaveLength(1);
    const videos = await request(app).get("/api/v1/channels/film-maker/videos");
    expect(videos.body.data.videos).toHaveLength(1);
    expect(videos.body.data.videos[0].likeCount).toBe(0);
  });

  it("updates the current channel description and display name", async () => {
    const update = await request(app).patch("/api/v1/channels/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ fullname: "Film Studio", description: "Short films" });
    expect(update.status).toBe(200);
    const profile = await request(app).get("/api/v1/channels/film-maker");
    expect(profile.body.data).toMatchObject({ fullname: "film studio", description: "Short films" });
  });
});
