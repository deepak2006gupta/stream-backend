import mongoose from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setTimeout as delay } from "node:timers/promises";

vi.mock("node:timers/promises", () => ({
    setTimeout: vi.fn(() => Promise.resolve())
}));

import connectDB from "../src/db/index.js";

const connectionInstance = {
    connection: {
        host: "mock.mongodb.local"
    }
};

const BASE_DELAY = Number(process.env.DB_RETRY_DELAY_MS || 1000);
const MAX_DELAY = Number(process.env.DB_MAX_RETRY_DELAY_MS || 30000);

describe("MongoDB connection resilience", () => {
    beforeEach(() => {
        process.env.MONGODB_URI = "mongodb://mock.mongodb.local/test";

        vi.spyOn(mongoose, "connect");
        vi.spyOn(mongoose, "disconnect");

        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});

        delay.mockReset();
        delay.mockResolvedValue(undefined);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("caps exponential retry delays at the configured maximum", async () => {
        const failureCount = 7;

        for (let i = 0; i < failureCount; i++) {
            mongoose.connect.mockRejectedValueOnce(
                new Error("Temporary connection failure")
            );
        }

        mongoose.connect.mockResolvedValueOnce(connectionInstance);

        await connectDB();

        const expectedDelays = Array.from(
            { length: failureCount },
            (_, index) =>
                Math.min(BASE_DELAY * (2 ** index), MAX_DELAY)
        );

        expect(
            delay.mock.calls.map(([milliseconds]) => milliseconds)
        ).toEqual(expectedDelays);
    });

    it("retries failed connections and recovers successfully", async () => {
        mongoose.connect
            .mockRejectedValueOnce(new Error("Temporary connection failure"))
            .mockRejectedValueOnce(new Error("Temporary connection failure"))
            .mockResolvedValueOnce(connectionInstance);

        const result = await connectDB();

        expect(result).toBe(connectionInstance);
        expect(mongoose.connect).toHaveBeenCalledTimes(3);
        expect(mongoose.connect).toHaveBeenNthCalledWith(
            1,
            process.env.MONGODB_URI,
            {
                serverSelectionTimeoutMS: Number(
                    process.env.DB_SERVER_SELECTION_TIMEOUT_MS || 5000
                )
            }
        );

        expect(delay.mock.calls.map(([milliseconds]) => milliseconds))
            .toEqual([
                Math.min(BASE_DELAY, MAX_DELAY),
                Math.min(BASE_DELAY * 2, MAX_DELAY)
            ]);
    });

    it("stops retrying when shutdown is requested during retry delay", async () => {
        const controller = new AbortController();

        mongoose.connect.mockRejectedValue(
            new Error("Database unavailable")
        );

        delay.mockImplementation(async () => {
            controller.abort();
        });

        await expect(
            connectDB({ signal: controller.signal })
        ).rejects.toThrow(
            "MongoDB connection retries stopped because the application is shutting down."
        );

        expect(mongoose.connect).toHaveBeenCalledTimes(1);
        expect(delay).toHaveBeenCalledTimes(1);
    });

    it("disconnects if a connection succeeds after shutdown was requested", async () => {
        const controller = new AbortController();

        mongoose.connect.mockImplementation(async () => {
            controller.abort();
            return connectionInstance;
        });

        mongoose.disconnect.mockResolvedValue(mongoose);

        await expect(
            connectDB({ signal: controller.signal })
        ).rejects.toThrow(
            "MongoDB connection retries stopped because the application is shutting down."
        );

        expect(mongoose.connect).toHaveBeenCalledTimes(1);
        expect(mongoose.disconnect).toHaveBeenCalledTimes(1);
    });
});
