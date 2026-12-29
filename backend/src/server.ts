import { createApp } from "./app.js";
import { adzunaEnabled, env, joobleEnabled, naukriEnabled, oauthEnabled } from "./config/env.js";
import { aiReady } from "./lib/ai.js";
import { connectDb, disconnectDb } from "./db.js";
import { startDispatcher } from "./services/dispatch.js";
import { startSearchSchedule } from "./services/job-search.js";

try {
  await connectDb(env.MONGODB_URI);
} catch (e) {
  console.error(`Couldn't connect to MongoDB at ${env.MONGODB_URI.replace(/\/\/[^@]*@/, "//***@")}`);
  console.error("Start it with `docker compose up -d`, or set MONGODB_URI to your Atlas cluster.");
  console.error((e as Error).message);
  process.exit(1);
}

let stopDispatcher = () => {};
const server = createApp().listen(env.PORT, () => {
  console.log(`ApplyPilot API on ${env.SERVER_URL}  (client ${env.CLIENT_URL})`);
  console.log(`Sign-in: email ✓  google ${oauthEnabled.google ? "✓" : "✗ (not configured)"}  linkedin ${oauthEnabled.linkedin ? "✓" : "✗ (not configured)"}`);
  // Sends approvals that were queued behind the daily cap, once there's room (checks every minute).
  // Started only once listening, so a server that fails to start never sends anything.
  const stopQueue = startDispatcher();
  // Runs each user's job search once a day at their chosen time.
  const stopSearch = startSearchSchedule();
  stopDispatcher = () => {
    stopQueue();
    stopSearch();
  };
  console.log(`AI: ${aiReady() ? `✓ (${env.GEMINI_MODEL})` : "✗ (set GEMINI_API_KEY to read resumes and write letters)"}  ·  Jobs (India): Naukri ${naukriEnabled() ? "✓" : "✗ (set APIFY_TOKEN)"}  Adzuna ${adzunaEnabled() ? "✓" : "✗"}  Jooble ${joobleEnabled() ? "✓" : "✗ (set JOOBLE_API_KEY)"}`);
});

server.on("error", async (e: NodeJS.ErrnoException) => {
  if (e.code === "EADDRINUSE") {
    console.error(`Port ${env.PORT} is already in use: another ApplyPilot API (or another app) is running.`);
    console.error("Stop it first, or set PORT in .env to a free port.");
  } else {
    console.error("Server error:", e.message);
  }
  await disconnectDb();
  process.exit(1);
});

const shutdown = async () => {
  stopDispatcher();
  server.close();
  await disconnectDb();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
