
import { Router } from "express";
import mongoose from "mongoose";

const router = Router();

// Liveness check: Is the application running?
router.get("/", (req, res) => {
    return res.status(200).json({
        status: "ok",
        message: "VidStream API is running",
        uptime: process.uptime(),
        timestamp: new Date().toISOString()
    });
});

// Readiness check: Can the application serve requests?
router.get("/ready", (req, res) => {
    const isShuttingDown = req.app.locals.isShuttingDown === true;
    const isDatabaseConnected = mongoose.connection.readyState === 1;

    if (isShuttingDown || !isDatabaseConnected) {
        return res.status(503).json({
            status: isShuttingDown ? "shutting_down" : "not_ready",
            database: isDatabaseConnected ? "connected" : "disconnected",
            message: isShuttingDown
                ? "Application is shutting down"
                : "Database connection is not ready"
        });
    }

    return res.status(200).json({
        status: "ready",
        database: "connected",
        message: "VidStream API is ready to serve requests"
    });
});

export default router;
