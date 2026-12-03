
import mongoose from "mongoose";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { app } from "../src/app.js";

const originalReadyState = mongoose.connection.readyState;

afterEach(() => {
  mongoose.connection.readyState = originalReadyState;
});

describe("Health routes", () => {
  it("returns 200 when the application is running", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
    expect(response.body.message).toBe("VidStream API is running");
  });

  it("returns uptime and a valid timestamp", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(typeof response.body.uptime).toBe("number");
    expect(Number.isFinite(Date.parse(response.body.timestamp))).toBe(true);
  });

  it("returns 200 when MongoDB is connected", async () => {
    mongoose.connection.readyState = 1;

    const response = await request(app).get("/health/ready");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ready");
    expect(response.body.database).toBe("connected");
  });

  it("returns 503 when MongoDB is disconnected", async () => {
    mongoose.connection.readyState = 0;

    const response = await request(app).get("/health/ready");

    expect(response.status).toBe(503);
    expect(response.body.status).toBe("not_ready");
    expect(response.body.database).toBe("disconnected");
  });
});
