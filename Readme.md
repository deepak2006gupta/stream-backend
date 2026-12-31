
# StreamMe Backend

A scalable, production-oriented REST API backend for a YouTube-like video-sharing platform. Built with Node.js, Express, and MongoDB, StreamMe provides authentication, user profile management, media uploads, database resilience, and application health monitoring.

## Features

### Authentication & User Management
- Secure user registration and login.
- JWT-based authentication using access and refresh tokens.
- HTTP-only cookie-based token management.
- Password hashing using bcrypt.
- User profile retrieval and updates.
- Avatar and cover image uploads using Cloudinary.

### Videos, Subscriptions, and Watch History
- Authenticated video uploads with public browsing and owner-managed metadata.
- Channel subscriptions with private subscription lists and public subscriber counts.
- Private, recent-first watch history for signed-in users.

### Database Resilience
- Automatic MongoDB reconnection with exponential backoff.
- Configurable retry intervals and maximum retry delays.
- Graceful cancellation of pending retries during shutdown.
- Cleanup of late database connections during application shutdown.
- Configurable MongoDB server selection timeout.

### Health Monitoring
- **Liveness Check:** Verifies that the application process is running.
- **Readiness Check:** Verifies database connectivity and application readiness.
- Returns appropriate HTTP status codes for health checks.

### Graceful Shutdown
- Handles `SIGINT` and `SIGTERM` signals.
- Stops accepting new HTTP requests during shutdown.
- Allows in-flight requests to complete.
- Forces server closure after the configured timeout.
- Properly disconnects the MongoDB connection.

### Testing
- Automated tests using Vitest.
- HTTP endpoint testing using Supertest.
- Database connection and recovery tests.
- Health check and authentication route tests.

## Technology Stack

| Category | Technologies |
|---|---|
| Runtime | Node.js |
| Backend Framework | Express.js |
| Database | MongoDB |
| ODM | Mongoose |
| Authentication | JWT |
| Password Security | bcrypt |
| Media Storage | Cloudinary |
| Middleware | CORS, cookie-parser |
| Testing | Vitest, Supertest, MongoMemoryServer |

## Project Structure

```text
stream-backend/
├── public/
├── src/
│   ├── controllers/
│   │   ├── subscription.controller.js
│   │   ├── user.controller.js
│   │   ├── video.controller.js
│   │   └── watchHistory.controller.js
│   ├── db/
│   │   └── index.js
│   ├── middlewares/
│   ├── models/
│   ├── routes/
│   │   ├── health.routes.js
│   │   ├── subscription.routes.js
│   │   ├── user.routes.js
│   │   └── video.routes.js
│   ├── utils/
│   ├── app.js
│   └── index.js
├── tests/
│   ├── auth.routes.test.js
│   ├── db.connection.test.js
│   ├── health.routes.test.js
│   ├── subscription.routes.test.js
│   └── video.routes.test.js
├── .env
├── .gitignore
└── package.json
```

## Getting Started

### Prerequisites

Make sure you have:

- Node.js installed.
- npm installed.
- A MongoDB database (local or MongoDB Atlas).
- A Cloudinary account.

### Installation

**1. Clone the repository**

```bash
git clone https://github.com/deepak2006gupta/stream-backend.git
```

**2. Navigate to the project directory**

```bash
cd stream-backend
```

**3. Install dependencies**

```bash
npm install
```

**4. Configure environment variables**

Create a `.env` file in the project root:

```env
# Application
PORT=8000
CORS_ORIGIN=*

# MongoDB
MONGODB_URI=<your_mongodb_connection_string>

# Database Resilience
DB_RETRY_DELAY_MS=1000
DB_MAX_RETRY_DELAY_MS=30000
DB_SERVER_SELECTION_TIMEOUT_MS=5000

# Graceful Shutdown
SHUTDOWN_TIMEOUT_MS=10000

# JWT Authentication
ACCESS_TOKEN_SECRET=<your_access_token_secret>
ACCESS_TOKEN_EXPIRY=1d

REFRESH_TOKEN_SECRET=<your_refresh_token_secret>
REFRESH_TOKEN_EXPIRY=10d

# Cloudinary
CLOUDINARY_CLOUD_NAME=<your_cloudinary_cloud_name>
CLOUDINARY_API_KEY=<your_cloudinary_api_key>
CLOUDINARY_API_SECRET=<your_cloudinary_api_secret>
```

Replace the placeholder values with your actual credentials.

**Important:** Never commit your `.env` file or expose database credentials, JWT secrets, or Cloudinary API secrets.

**5. Start the development server**

```bash
npm run dev
```

## Health Check Endpoints

The application exposes health endpoints for monitoring and deployment environments.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Checks whether the application is alive. |
| GET | `/health/ready` | Checks whether the application is ready to receive traffic. |

### Liveness Response

```json
{
  "status": "ok",
  "uptime": 120,
  "timestamp": "2026-12-08T10:00:00.000Z"
}
```

### Readiness Response

When the database is connected, the readiness endpoint returns HTTP `200`.

When the database is disconnected or the application is shutting down, it returns HTTP `503`.

## Video API

Video upload requires an access token and multipart form data containing `videoFile`, `thumbnail`, `title`, and `description`. The video and thumbnail are stored in Cloudinary; the video duration and Cloudinary asset IDs are stored with the video record.

| Method | Endpoint | Access | Description |
|---|---|---|---|
| POST | `/api/v1/videos` | Authenticated | Upload a video and thumbnail. |
| GET | `/api/v1/videos?page=1&limit=12&q=term` | Public | Browse published videos with search and pagination. |
| GET | `/api/v1/videos/:videoId` | Public | Retrieve a published video and increment its view count; signed-in views are added to watch history. |
| GET | `/api/v1/videos/user/:userId` | Public | List a channel's published videos. |
| PATCH | `/api/v1/videos/:videoId` | Owner | Update title, description, or `isPublished`. |
| DELETE | `/api/v1/videos/:videoId` | Owner | Delete the video and remove its Cloudinary assets. |

Video upload accepts files up to 100 MB per file. Send the access token as an `Authorization: Bearer <token>` header or in the `accessToken` cookie.

## Subscription API

Subscriptions belong to the authenticated user making the request. A channel's public summary exposes only its subscriber count; subscriber identities are not public.

| Method | Endpoint | Access | Description |
|---|---|---|---|
| POST | `/api/v1/subscriptions/:channelId` | Authenticated | Subscribe to a channel. Duplicate requests return `409`. |
| DELETE | `/api/v1/subscriptions/:channelId` | Authenticated | Unsubscribe from a channel. Repeating the request is safe. |
| GET | `/api/v1/subscriptions/channel/:channelId` | Public | Get the channel's subscriber count. |
| GET | `/api/v1/subscriptions/status/:channelId` | Authenticated | Get the current user's subscription status and the count. |
| GET | `/api/v1/subscriptions/subscribed` | Authenticated | List the current user's subscribed channels. |

## Watch History API

Watch history is private to each account, ordered with the most recently watched video first, and capped at 100 entries. Viewing a video while signed in records it automatically.

| Method | Endpoint | Access | Description |
|---|---|---|---|
| GET | `/api/v1/users/watch-history?page=1&limit=20` | Authenticated | List recent published videos from watch history. |
| POST | `/api/v1/users/watch-history/:videoId` | Authenticated | Add a published video to recent history. |
| DELETE | `/api/v1/users/watch-history/:videoId` | Authenticated | Remove one video from history. |
| DELETE | `/api/v1/users/watch-history` | Authenticated | Clear all watch history. |

## Comments API

Comments are attached to published videos and authored by the signed-in user. Replies use a parent comment ID and are limited to one level. Deleting a top-level comment also deletes its replies. Video detail responses include a total `commentCount`.

| Method | Endpoint | Access | Description |
|---|---|---|---|
| POST | `/api/v1/videos/:videoId/comments` | Authenticated | Create a top-level comment. |
| GET | `/api/v1/videos/:videoId/comments?page=1&limit=20` | Public | List top-level comments with reply counts. |
| POST | `/api/v1/comments/:commentId/replies` | Authenticated | Reply to a top-level comment. |
| GET | `/api/v1/comments/:commentId/replies?page=1&limit=20` | Public | List a comment's replies. |
| PATCH | `/api/v1/comments/:commentId` | Author | Edit comment text. |
| DELETE | `/api/v1/comments/:commentId` | Author | Delete a comment and its replies. |

## Likes API

Signed-in users can like videos and comments, including replies. Repeating a like or unlike request is safe. Video and comment responses include `likeCount`.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/v1/likes/videos/:targetId` | Get the current user's video like status and count. |
| PUT | `/api/v1/likes/videos/:targetId` | Like a video. |
| DELETE | `/api/v1/likes/videos/:targetId` | Unlike a video. |
| GET | `/api/v1/likes/comments/:targetId` | Get the current user's comment like status and count. |
| PUT | `/api/v1/likes/comments/:targetId` | Like a comment or reply. |
| DELETE | `/api/v1/likes/comments/:targetId` | Unlike a comment or reply. |

## Channel Profiles API

Channels use the account username as their public address. Profile updates accept `fullname` and `description`. Avatar and cover uploads use the existing user endpoints.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/v1/channels?q=film&page=1&limit=20` | Search public channels by username or name. |
| GET | `/api/v1/channels/:username` | Get a public profile with subscriber and published-video counts. |
| GET | `/api/v1/channels/:username/videos?page=1&limit=20` | List published videos with like counts. |
| PATCH | `/api/v1/channels/me` | Update the signed-in user's display name or description. |

## Database Resilience Configuration

The database connection module supports configurable retry and timeout behavior.

| Environment Variable | Default | Description |
|---|---:|---|
| `DB_RETRY_DELAY_MS` | 1000 | Initial retry delay in milliseconds. |
| `DB_MAX_RETRY_DELAY_MS` | 30000 | Maximum retry delay in milliseconds. |
| `DB_SERVER_SELECTION_TIMEOUT_MS` | 5000 | MongoDB server selection timeout. |
| `SHUTDOWN_TIMEOUT_MS` | 10000 | Maximum wait for in-flight HTTP requests during shutdown. |

The reconnection mechanism uses exponential backoff to progressively increase retry intervals while limiting the maximum delay.

## Running Tests

Run the automated test suite:

```bash
npm test
```

The test suite covers:

- Authentication routes.
- Video, subscription, and watch-history routes.
- Health and readiness endpoints.
- MongoDB connection retry behavior.
- Recovery after database connection failures.
- Cancellation of pending retries.
- Cleanup of late database connections.

## Graceful Shutdown Workflow

The application follows a controlled shutdown process:

1. Receives a `SIGINT` or `SIGTERM` signal.
2. Marks the application as not ready.
3. Aborts pending database retry delays.
4. Stops accepting new HTTP connections.
5. Waits for ongoing requests to complete.
6. Forces closure if the shutdown timeout is exceeded.
7. Disconnects the MongoDB connection.

## Security Considerations

- Passwords are hashed before being stored.
- Authentication uses JWT access and refresh tokens.
- Tokens are managed through HTTP-only cookies.
- Sensitive credentials are configured through environment variables.
- Production deployments should use a restricted `CORS_ORIGIN` instead of `*`.
- HTTPS should be enabled in production environments.

## Future Improvements

- API request validation and standardization.
- Rate limiting and advanced security hardening.
- Structured application logging.
- Docker containerization.
- CI/CD pipeline integration.
- Production monitoring and observability.
- API documentation with Swagger/OpenAPI.

## Author

**Deepak Gupta**

- GitHub: [deepak2006gupta](https://github.com/deepak2006gupta)

---

If you find this project useful, consider giving it a ⭐ on GitHub.
