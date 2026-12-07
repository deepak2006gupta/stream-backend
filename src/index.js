
import dotenv from "dotenv";

dotenv.config({ path: "./.env" });

const { app } = await import("./app.js");
const { default: connectDB } = await import("./db/index.js");
const { default: mongoose } = await import("mongoose");

const PORT = process.env.PORT || 8000;

const connectionController = new AbortController();

let isShuttingDown = false;

let connectionPromise;

app.locals.isShuttingDown = false;

// Start HTTP server
const server = app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});

// Start MongoDB connection with automatic retries
connectionPromise = connectDB({
    signal: connectionController.signal
});

connectionPromise.catch((error) => {
    if (!isShuttingDown) {
        console.error("MongoDB connection process stopped:", error.message);
    }
});

// Graceful shutdown handler

const shutdown = async (signal) => {
    if (isShuttingDown) {
        return;
    }

    isShuttingDown = true;
    app.locals.isShuttingDown = true;

    console.log(`${signal} received. Starting graceful shutdown...`);

    // Stop pending MongoDB retry delays
    connectionController.abort();

    try {
        // Stop accepting new HTTP connections immediately
        const httpClosePromise = new Promise((resolve, reject) => {
            server.close((error) => {
                if (error) {
                    reject(error);
                } else {
                    resolve();
                }
            });
        });

        // Force-close remaining HTTP connections after 10 seconds
        const shutdownTimeout = Number(
            process.env.SHUTDOWN_TIMEOUT_MS || 10000
        );

        const forceCloseTimer = setTimeout(() => {
            console.warn(
                "Shutdown timeout reached. Closing remaining HTTP connections."
            );

            server.closeAllConnections();
        }, shutdownTimeout);

        try {
            await httpClosePromise;
            console.log("HTTP server closed.");
        } finally {
            clearTimeout(forceCloseTimer);
        }

        // Wait for any active MongoDB connection attempt to settle
        if (connectionPromise) {
            try {
                await connectionPromise;
            } catch {
                // Expected if shutdown interrupted connection retries
            }
        }

        // Close MongoDB connection
        await mongoose.disconnect();

        console.log("MongoDB disconnected.");
        console.log("Graceful shutdown completed.");

    } catch (error) {
        console.error("Error during graceful shutdown:", error);
        process.exitCode = 1;
    }
};


process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
