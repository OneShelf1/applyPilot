// Vercel entry point: every /api/* request comes here (see vercel.json).
// Locally the API runs from backend/src/server.ts instead.
// Set before anything makes a date: daily caps and times shown to users are in Indian time.
process.env.TZ = "Asia/Kolkata";

const { createApp } = await import("../backend/dist/app.js");
const { connectDb } = await import("../backend/dist/db.js");
const { env } = await import("../backend/dist/config/env.js");

const app = createApp();
let connecting; // shared by all requests this instance handles

export default async function handler(req, res) {
  try {
    connecting ??= connectDb(env.MONGODB_URI);
    await connecting;
  } catch (e) {
    connecting = undefined; // try again on the next request
    console.error("Couldn't connect to MongoDB:", e.message);
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: { code: "db_unavailable", message: "The service is temporarily unavailable. Please try again." } }));
    return;
  }
  app(req, res);
}
