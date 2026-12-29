import { afterAll, beforeAll, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";

process.env.CRON_SECRET = "test-cron-secret-0123456789";
const { createApp } = await import("../src/app.js");
const { connectDb, disconnectDb } = await import("../src/db.js");

let mongo: MongoMemoryServer | undefined;
beforeAll(async () => {
  const uri = process.env.MONGODB_TEST_URI;
  if (!uri) mongo = await MongoMemoryServer.create();
  await connectDb(uri ? `${uri}/applypilot_test_cron` : mongo!.getUri());
});
afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await disconnectDb();
  await mongo?.stop();
});

it("runs the daily job only with the right secret", async () => {
  const app = createApp();
  await request(app).get("/api/cron/daily").expect(401);
  await request(app).get("/api/cron/daily").set("Authorization", "Bearer wrong").expect(401);
  const ok = await request(app).get("/api/cron/daily").set("Authorization", "Bearer test-cron-secret-0123456789").expect(200);
  expect(ok.body).toEqual({ sent: 0, jobsAdded: 0 });
});
