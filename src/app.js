import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';

const app = express();

app.use(cors({
    origin: process.env.CORS_ORIGIN,
    credentials: true
}));

app.use(express.json({
    limit: "20kb"
}));

app.use(express.urlencoded({
    extended: true,
    limit: "20kb"
}));

app.use(express.static("public"));

app.use(cookieParser());


//routes import
import userRoutes from './routes/user.routes.js';
import healthRoutes from './routes/health.routes.js';
import videoRoutes from './routes/video.routes.js';
import subscriptionRoutes from './routes/subscription.routes.js';
import commentRoutes from './routes/comment.routes.js';
import likeRoutes from './routes/like.routes.js';
import channelRoutes from './routes/channel.routes.js';

//routes declaration
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/videos", videoRoutes);
app.use("/api/v1/subscriptions", subscriptionRoutes);
app.use("/api/v1/comments", commentRoutes);
app.use("/api/v1/likes", likeRoutes);
app.use("/api/v1/channels", channelRoutes);
app.use("/health", healthRoutes);

// Return application errors as a consistent JSON response.
app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);

    // Map common ODM and multipart errors to client-safe status codes.
    const statusCode = error.statusCode || error.status
        || (error.code === 11000 ? 409 : 0)
        || (error.name === "MulterError" || error.name === "ValidationError" || error.name === "CastError" ? 400 : 500);
    const message = statusCode >= 500
        ? "Internal server error"
        : error.code === 11000
        ? "A record with that value already exists"
        : error.message || "Internal server error";

    return res.status(statusCode).json({
        success: false,
        message,
        errors: statusCode >= 500 ? [] : error.errors || [],
    });
});

export { app };
