/**
 * Resume upload, the user's mailbox, job search and server status. All signed-in only, all
 * scoped to the current user.
 *
 *   GET    /api/status                 what's configured on this server (AI, Adzuna) + mailbox
 *   POST   /api/profile/resume         upload a PDF (body: application/pdf, ≤ 4 MB) → parsed profile
 *   POST   /api/profile/resume/retry   read the stored PDF again after a failed read
 *   DELETE /api/profile/resume         forget the stored PDF (the profile stays)
 *   GET    /api/mailbox                connection details (never the password)
 *   PUT    /api/mailbox                connect: checks the login with the provider, then saves
 *   POST   /api/mailbox/test           sends a test email to yourself
 *   DELETE /api/mailbox                disconnect
 *   POST   /api/jobs/search            run the job search now (at most once a minute)
 */
import express, { Router, type Request } from "express";
import type { Types } from "mongoose";
import { z } from "zod";
import { env } from "../config/env.js";
import { aiReady, parseResumePdf } from "../lib/ai.js";
import { decryptBuffer, encryptBuffer } from "../lib/crypto.js";
import { badRequest, HttpError } from "../lib/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { Profile } from "../models/app-data.js";
import { searchJobsForUser } from "../services/job-search.js";
import { SOURCES } from "../services/job-sources.js";
import { ALLOWED_PORTS, disconnectMailbox, publicMailbox, saveMailbox, sendTestEmail } from "../services/mailbox.js";
import { getProfile, profileFromResume, publicResumeFile } from "../services/profile.js";
import { updateProfile } from "../services/profile-update.js";

export const featuresRouter = Router();
featuresRouter.use(requireAuth);
const uid = (req: Request) => req.user!._id;

featuresRouter.get("/status", async (req, res) => {
  res.json({
    ai: { ready: aiReady(), model: aiReady() ? env.GEMINI_MODEL : null },
    search: { Naukri: SOURCES.Naukri.enabled(), Adzuna: SOURCES.Adzuna.enabled(), Jooble: SOURCES.Jooble.enabled() },
    mailbox: await publicMailbox(uid(req)),
  });
});

/* ---------- Resume PDF ---------- */
const MAX_PDF = 4 * 1024 * 1024; // Vercel refuses requests over 4.5 MB
const busy = new Set<string>(); // one upload at a time per user

featuresRouter.post("/profile/resume", express.raw({ type: "application/pdf", limit: MAX_PDF }), async (req, res) => {
  const userId = uid(req);
  const pdf = req.body;
  if (!Buffer.isBuffer(pdf) || !pdf.length) throw badRequest("Upload a PDF file (Content-Type: application/pdf).");
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw badRequest("That file isn't a PDF.");
  const rawName = String(req.get("x-file-name") ?? "resume.pdf");
  let name = "resume.pdf";
  try {
    name = decodeURIComponent(rawName).replace(/[\\/\r\n"]/g, "").slice(0, 120) || "resume.pdf";
  } catch {
    /* keep default */
  }

  const key = String(userId);
  if (busy.has(key)) throw new HttpError(409, "busy", "Your last upload is still being read. Wait a moment.");
  busy.add(key);
  try {
    // Keep the file (encrypted) either way: it's attached to emailed applications.
    const resumeFile = { name, size: pdf.length, uploadedAt: new Date(), status: aiReady() ? "reading" : "unread", startedAt: new Date() };
    await Profile.updateOne({ userId }, { $set: { pdfEnc: encryptBuffer(pdf), resumeFile } }, { upsert: false });
    if (!aiReady()) {
      return res.json({ ...(await currentState(userId)), parsed: false, notice: "Saved your PDF. AI isn't set up on this server, so fill in your profile by hand." });
    }
    res.json(await readResume(userId, pdf));
  } finally {
    busy.delete(key);
  }
});

/** Read the stored PDF again, after a failed read. */
featuresRouter.post("/profile/resume/retry", async (req, res) => {
  const userId = uid(req);
  const key = String(userId);
  if (busy.has(key)) throw new HttpError(409, "busy", "Your resume is still being read. Wait a moment.");
  if (!aiReady()) throw new HttpError(503, "ai_not_configured", "AI isn't set up on this server, so fill in your profile by hand.");
  busy.add(key);
  try {
    const doc = await Profile.findOne({ userId }).select("+pdfEnc");
    if (!doc?.pdfEnc) throw badRequest("Upload your resume first.");
    await Profile.updateOne({ userId }, { $set: { "resumeFile.status": "reading", "resumeFile.startedAt": new Date() }, $unset: { "resumeFile.error": 1 } });
    res.json(await readResume(userId, decryptBuffer(doc.pdfEnc)));
  } finally {
    busy.delete(key);
  }
});

async function currentState(userId: Types.ObjectId) {
  const [profile, doc] = await Promise.all([getProfile(userId), Profile.findOne({ userId }).select("resumeFile")]);
  return { profile, resumeFile: publicResumeFile(doc?.resumeFile) };
}

/** AI-reads a PDF into the profile and records how it went. On failure the profile is left alone. */
async function readResume(userId: Types.ObjectId, pdf: Buffer) {
  // Only if the file is still there: the user may have removed it meanwhile.
  const record = (set: Record<string, unknown>) => Profile.updateOne({ userId, "resumeFile.name": { $exists: true } }, { $set: set });
  try {
    const parsed = await parseResumePdf(pdf);
    if (!parsed.experience.length && !parsed.education.length && !parsed.skills.length) {
      throw new HttpError(422, "nothing_found", "No experience, education or skills were found in this PDF. If it's a scan or a photo, try a PDF exported from your editor.");
    }
    const before = await getProfile(userId);
    const next = profileFromResume(parsed);
    if (!next.email && before?.email) next.email = before.email;
    if (!next.name && before?.name) next.name = before.name;
    const { profile, jobs, apps, flaggedDrafts } = await updateProfile(userId, next, { fromUpload: true });
    await record({ "resumeFile.status": "read" });
    const lines = profile.experience.reduce((n, e) => n + e.lines.length, 0);
    const { resumeFile } = await currentState(userId);
    return { profile, jobs, apps, flaggedDrafts, resumeFile, parsed: true, notice: `Read ${profile.experience.length} role${profile.experience.length === 1 ? "" : "s"}, ${lines} resume lines and ${profile.skills.length} skills. Check every field.` };
  } catch (e) {
    if (!(e instanceof HttpError)) console.error("[resume]", (e as Error).message);
    const error = e instanceof HttpError ? e.message : "Something went wrong while reading your resume.";
    await record({ "resumeFile.status": "failed", "resumeFile.error": error });
    return { ...(await currentState(userId)), parsed: false, failed: true, notice: `${error} Your PDF is saved, but your profile hasn't changed.` };
  }
}

featuresRouter.delete("/profile/resume", async (req, res) => {
  await Profile.updateOne({ userId: uid(req) }, { $unset: { pdfEnc: 1, resumeFile: 1 } });
  res.status(204).end();
});

/* ---------- Mailbox ---------- */
const mailboxBody = z
  .object({
    host: z.string().trim().toLowerCase().min(3, "Enter your SMTP server, e.g. smtp.gmail.com.").max(253).regex(/^[a-z0-9.-]+$/, "Use a server name like smtp.gmail.com."),
    port: z.number().int().refine((p) => ALLOWED_PORTS.includes(p), `Use port ${ALLOWED_PORTS.join(", ")}.`),
    secure: z.boolean(),
    user: z.email("Enter the email address you sign in with.").max(254),
    pass: z.string().min(1, "Enter the app password.").max(256),
    fromName: z.string().trim().max(100).regex(/^[^\r\n<>"]*$/, "No quotes or angle brackets."),
  })
  .strict();

featuresRouter.get("/mailbox", async (req, res) => res.json({ mailbox: await publicMailbox(uid(req)) }));
featuresRouter.put("/mailbox", validate({ body: mailboxBody }), async (req, res) => res.json({ mailbox: await saveMailbox(uid(req), req.body) }));
featuresRouter.post("/mailbox/test", async (req, res) => {
  const r = await sendTestEmail(uid(req));
  res.json({ sentTo: r.from });
});
featuresRouter.delete("/mailbox", async (req, res) => {
  await disconnectMailbox(uid(req));
  res.status(204).end();
});

/* ---------- Job search ---------- */
const lastRun = new Map<string, number>();
featuresRouter.post("/jobs/search", async (req, res) => {
  const key = String(uid(req));
  const since = Date.now() - (lastRun.get(key) ?? 0);
  if (since < 60_000) throw new HttpError(429, "rate_limited", `You just searched. Try again in ${Math.ceil((60_000 - since) / 1000)} s.`);
  lastRun.set(key, Date.now());
  res.json({ result: await searchJobsForUser(uid(req)) });
});
