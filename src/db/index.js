
import mongoose from "mongoose";
import { setTimeout as delay } from "node:timers/promises";

const BASE_RETRY_DELAY_MS = Number(
    process.env.DB_RETRY_DELAY_MS || 1000
);

const MAX_RETRY_DELAY_MS = Number(
    process.env.DB_MAX_RETRY_DELAY_MS || 30000
);

const SERVER_SELECTION_TIMEOUT_MS = Number(
    process.env.DB_SERVER_SELECTION_TIMEOUT_MS || 5000
);

const connectDB = async ({ signal } = {}) => {
    let attempt = 0;

    while (!signal?.aborted) {
        try {
            const connectionInstance = await mongoose.connect(
                process.env.MONGODB_URI,
                {
                    serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS
                }
            );

            // Prevent a late connection from surviving shutdown.
            if (signal?.aborted) {
                await mongoose.disconnect();

                throw new Error("Application shutdown requested.");
            }

            console.log(
                `MONGO DB CONNECTION SUCCESSFUL: ${connectionInstance.connection.host}`
            );

            return connectionInstance;

        } catch (error) {
            if (signal?.aborted) {
                break;
            }

            attempt++;

            const retryDelay = Math.min(
                BASE_RETRY_DELAY_MS * (2 ** (attempt - 1)),
                MAX_RETRY_DELAY_MS
            );

            console.error(
                `MONGO DB CONNECTION FAILED (Attempt ${attempt}):`,
                error.message
            );

            console.log(
                `Retrying MongoDB connection in ${retryDelay}ms...`
            );

            try {
                await delay(retryDelay, undefined, { signal });
            } catch (delayError) {
                if (signal?.aborted) {
                    break;
                }

                throw delayError;
            }
        }
    }

    throw new Error(
        "MongoDB connection retries stopped because the application is shutting down."
    );
};

export default connectDB;
