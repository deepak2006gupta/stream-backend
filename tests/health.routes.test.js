
import mongoose from "mongoose";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { app } from "../src/app.js";

const originalReadyState = mongoose.connection.readyState;
const originalShutdownState = app.locals.isShuttingDown;

afterEach(() => {
    mongoose.connection.readyState = originalReadyState;
    app.locals.isShuttingDown = originalShutdownState;
});

describe("Health routes", () => {
    it("returns 503 when the application is shutting down", async () => {
        mongoose.connection.readyState = 1;
        app.locals.isShuttingDown = true;

        const response = await request(app).get("/health/ready");

        expect(response.status).toBe(503);
        expect(response.body.status).toBe("shutting_down");
        expect(response.body.database).toBe("connected");
    });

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

    it("becomes ready when MongoDB reconnects", async () => {
        mongoose.connection.readyState = 0;

        const disconnectedResponse = await request(app).get("/health/ready");

        expect(disconnectedResponse.status).toBe(503);
        expect(disconnectedResponse.body.status).toBe("not_ready");

        // Simulate successful MongoDB reconnection
        mongoose.connection.readyState = 1;

        const connectedResponse = await request(app).get("/health/ready");

        expect(connectedResponse.status).toBe(200);
        expect(connectedResponse.body.status).toBe("ready");
        expect(connectedResponse.body.database).toBe("connected");
    });

    it("returns 503 when MongoDB is disconnected", async () => {
        mongoose.connection.readyState = 0;

        const response = await request(app).get("/health/ready");

        expect(response.status).toBe(503);
        expect(response.body.status).toBe("not_ready");
        expect(response.body.database).toBe("disconnected");
    });
});
