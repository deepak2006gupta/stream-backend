import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { app } from "../src/app.js";
import { Subscription } from "../src/models/subscription.model.js";
import { User } from "../src/models/user.model.js";

let mongoServer;
let subscriber;
let channel;
let subscriberToken;

beforeAll(async () => {
  process.env.ACCESS_TOKEN_SECRET = "subscription-test-access-secret";
  process.env.ACCESS_TOKEN_EXPIRY = "15m";
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

beforeEach(async () => {
  subscriber = await User.create({
    username: "subscriber",
    email: "subscriber@example.com",
    fullname: "Test Subscriber",
    avatar: "https://media.example.test/subscriber.jpg",
    password: "password123",
  });
  channel = await User.create({
    username: "channel-owner",
    email: "channel@example.com",
    fullname: "Channel Owner",
    avatar: "https://media.example.test/channel.jpg",
    password: "password123",
  });
  subscriberToken = subscriber.generateAccessToken();
});

afterEach(async () => {
  await Promise.all([Subscription.deleteMany({}), User.deleteMany({})]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe("Subscription routes", () => {
  it("subscribes, reports counts and status, lists channels, and unsubscribes", async () => {
    const unauthenticatedList = await request(app).get("/api/v1/subscriptions/subscribed");
    expect(unauthenticatedList.status).toBe(401);

    const initialSummary = await request(app)
      .get(`/api/v1/subscriptions/channel/${channel._id}`);
    expect(initialSummary.status).toBe(200);
    expect(initialSummary.body.data.subscriberCount).toBe(0);

    const subscribeResponse = await request(app)
      .post(`/api/v1/subscriptions/${channel._id}`)
      .set("Authorization", `Bearer ${subscriberToken}`);
    expect(subscribeResponse.status).toBe(201);
    expect(subscribeResponse.body.data.subscribed).toBe(true);

    // Verify duplicate requests are rejected while the unique index protects race conditions.
    const duplicateSubscribe = await request(app)
      .post(`/api/v1/subscriptions/${channel._id}`)
      .set("Authorization", `Bearer ${subscriberToken}`);
    expect(duplicateSubscribe.status).toBe(409);

    const selfSubscribe = await request(app)
      .post(`/api/v1/subscriptions/${subscriber._id}`)
      .set("Authorization", `Bearer ${subscriberToken}`);
    expect(selfSubscribe.status).toBe(400);

    const statusResponse = await request(app)
      .get(`/api/v1/subscriptions/status/${channel._id}`)
      .set("Authorization", `Bearer ${subscriberToken}`);
    expect(statusResponse.status).toBe(200);
    expect(statusResponse.body.data).toMatchObject({ subscribed: true, subscriberCount: 1 });

    const subscribedChannels = await request(app)
      .get("/api/v1/subscriptions/subscribed")
      .set("Authorization", `Bearer ${subscriberToken}`);
    expect(subscribedChannels.status).toBe(200);
    expect(subscribedChannels.body.data).toHaveLength(1);
    expect(subscribedChannels.body.data[0].username).toBe("channel-owner");
    expect(subscribedChannels.body.data[0].email).toBeUndefined();

    const unsubscribeResponse = await request(app)
      .delete(`/api/v1/subscriptions/${channel._id}`)
      .set("Authorization", `Bearer ${subscriberToken}`);
    expect(unsubscribeResponse.status).toBe(200);
    expect(unsubscribeResponse.body.data.subscribed).toBe(false);

    const finalSummary = await request(app)
      .get(`/api/v1/subscriptions/channel/${channel._id}`);
    expect(finalSummary.body.data.subscriberCount).toBe(0);

    const emptySubscriptions = await request(app)
      .get("/api/v1/subscriptions/subscribed")
      .set("Authorization", `Bearer ${subscriberToken}`);
    expect(emptySubscriptions.body.data).toHaveLength(0);
  });

  it("validates channel IDs and reports missing channels", async () => {
    const invalidIdResponse = await request(app)
      .post("/api/v1/subscriptions/not-an-id")
      .set("Authorization", `Bearer ${subscriberToken}`);
    expect(invalidIdResponse.status).toBe(400);

    const missingChannelResponse = await request(app)
      .post(`/api/v1/subscriptions/${new mongoose.Types.ObjectId()}`)
      .set("Authorization", `Bearer ${subscriberToken}`);
    expect(missingChannelResponse.status).toBe(404);
  });
});
