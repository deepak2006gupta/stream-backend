import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";

vi.mock("../src/utils/FileUpload.js", async () => {
  const pathModule = await import("node:path");
  const fsModule = await import("node:fs");

  const deleteLocalFile = vi.fn((filePath) => {
    if (filePath && fsModule.existsSync(filePath)) {
      fsModule.unlinkSync(filePath);
    }
  });

  return {
    uploadToCloudinary: vi.fn(async (filePath) => {
      if (!filePath) {
        return null;
      }

      deleteLocalFile(filePath);
      return {
        url: `https://mock-cloudinary.local/${pathModule.basename(filePath)}`,
      };
    }),
    deleteLocalFile,
  };
});

import { app } from "../src/app.js";
import { User } from "../src/models/user.model.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mongoServer;

beforeAll(async () => {
  process.env.ACCESS_TOKEN_SECRET = "test-access-secret";
  process.env.REFRESH_TOKEN_SECRET = "test-refresh-secret";
  process.env.ACCESS_TOKEN_EXPIRY = "15m";
  process.env.REFRESH_TOKEN_EXPIRY = "7d";

  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterEach(async () => {
  await User.deleteMany({});
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe("User auth routes", () => {
  it("registers, logs in, refreshes token, resets password, and logs out", async () => {
    const avatarFixturePath = path.resolve(__dirname, "fixtures", "avatar.jpg");

    const registerResponse = await request(app)
      .post("/api/v1/users/register")
      .field("username", "deepak")
      .field("email", "deepak@example.com")
      .field("fullname", "Deepak Gupta")
      .field("password", "pass1234")
      .attach("avatar", avatarFixturePath);

    expect(registerResponse.status).toBe(201);

    const loginResponse = await request(app).post("/api/v1/users/login").send({
      email: "deepak@example.com",
      password: "pass1234",
    });

    expect(loginResponse.status).toBe(200);
    expect(loginResponse.body.data.user.username).toBe("deepak");
    expect(loginResponse.body.data.accessToken).toBeUndefined();
    expect(loginResponse.body.data.refreshToken).toBeUndefined();

    const setCookieHeaders = loginResponse.headers["set-cookie"] ?? [];
    const accessTokenCookie = setCookieHeaders.find((cookie) => cookie.startsWith("accessToken="));
    const refreshTokenCookie = setCookieHeaders.find((cookie) => cookie.startsWith("refreshToken="));

    expect(accessTokenCookie).toBeTruthy();
    expect(refreshTokenCookie).toBeTruthy();

    const refreshResponse = await request(app)
      .post("/api/v1/users/refresh-token")
      .set("Cookie", [refreshTokenCookie]);

    expect(refreshResponse.status).toBe(200);
    expect(refreshResponse.body.data.refreshToken).toBeUndefined();

    // Verify partial profile updates retain public account fields without secrets.
    const accountUpdateResponse = await request(app)
      .patch("/api/v1/users/update-account")
      .set("Cookie", [accessTokenCookie])
      .send({ fullname: "Updated Name" });
    expect(accountUpdateResponse.status).toBe(200);
    expect(accountUpdateResponse.body.data.fullname).toBe("updated name");
    expect(accountUpdateResponse.body.data.refreshToken).toBeUndefined();

    const invalidPasswordChange = await request(app)
      .patch("/api/v1/users/change-password")
      .set("Cookie", [accessTokenCookie])
      .send({ oldPassword: "pass1234", newPassword: "short" });
    expect(invalidPasswordChange.status).toBe(400);

    const resetResponse = await request(app)
      .post("/api/v1/users/reset-password")
      .set("Cookie", [accessTokenCookie])
      .send({ password: "newPass1234" });

    expect(resetResponse.status).toBe(200);

    const logoutResponse = await request(app)
      .post("/api/v1/users/logout")
      .set("Cookie", [accessTokenCookie]);

    expect(logoutResponse.status).toBe(200);

    const reloginResponse = await request(app).post("/api/v1/users/login").send({
      email: "deepak@example.com",
      password: "newPass1234",
    });

    expect(reloginResponse.status).toBe(200);
  });

  it("normalizes registration identifiers and rejects duplicates regardless of case", async () => {
    const avatarFixturePath = path.resolve(__dirname, "fixtures", "avatar.jpg");
    const firstRegistration = await request(app)
      .post("/api/v1/users/register")
      .field("username", "CaseUser")
      .field("email", "CaseUser@example.com")
      .field("fullname", "Case User")
      .field("password", "pass1234")
      .attach("avatar", avatarFixturePath);

    expect(firstRegistration.status).toBe(201);
    expect(firstRegistration.body.data.username).toBe("caseuser");

    // Verify normalized duplicate detection returns a conflict instead of a database error.
    const duplicateRegistration = await request(app)
      .post("/api/v1/users/register")
      .field("username", "another-user")
      .field("email", "CASEUSER@EXAMPLE.COM")
      .field("fullname", "Another User")
      .field("password", "pass1234")
      .attach("avatar", avatarFixturePath);

    expect(duplicateRegistration.status).toBe(409);
  });

  it("rejects missing and short passwords with client errors", async () => {
    const missingPasswordResponse = await request(app)
      .post("/api/v1/users/login")
      .send({ email: "missing@example.com" });
    expect(missingPasswordResponse.status).toBe(400);

    const shortPasswordRegistration = await request(app)
      .post("/api/v1/users/register")
      .field("username", "short-password")
      .field("email", "short@example.com")
      .field("fullname", "Short Password")
      .field("password", "short")
      .attach("avatar", path.resolve(__dirname, "fixtures", "avatar.jpg"));
    expect(shortPasswordRegistration.status).toBe(400);
  });
});
