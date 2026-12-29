/**
 * GET /api/cron/daily: the background work, for hosts where the server doesn't stay running (Vercel).
 * Vercel calls it once a day (vercel.json) with "Authorization: Bearer <CRON_SECRET>".
 * Without CRON_SECRET it's switched off; an always-on server uses the timers in server.ts instead.
 */
import { Router } from "express";
import { env } from "../config/env.js";
import { HttpError } from "../lib/errors.js";
import { dispatchAll } from "../services/dispatch.js";
import { runDueSearches } from "../services/job-search.js";

export const cronRouter = Router();

cronRouter.get("/daily", async (req, res) => {
  if (!env.CRON_SECRET || req.get("authorization") !== `Bearer ${env.CRON_SECRET}`) throw new HttpError(401, "unauthorized", "Not allowed.");
  const sent = await dispatchAll();
  const jobsAdded = await runDueSearches({ ignoreTime: true });
  console.log(`[cron] sent ${sent}, new jobs ${jobsAdded}`);
  res.json({ sent, jobsAdded });
});
