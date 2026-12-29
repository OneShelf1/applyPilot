import { Router, type Request, type Response } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { conflict, HttpError, notFound } from "../lib/errors.js";
import { revokeAllSessions, clearRefreshCookie } from "../lib/tokens.js";
import { requireAuth } from "../middleware/auth.js";
import { idParams, validate } from "../middleware/validate.js";
import { Application, Job, LogEntry, MailAccount, Preferences, Profile } from "../models/app-data.js";
import { countSentToday, markAppliedByHand, markSent } from "../services/dispatch.js";
import { checkSentences, saveEditedSentence, syncDrafts } from "../services/draft-check.js";
import { buildDraft } from "../services/drafting.js";
import { publicMailbox } from "../services/mailbox.js";
import { addManualJob, visibleJobs } from "../services/job-search.js";
import { clearSampleData, hasSampleData } from "../services/new-user.js";
import { getProfile, publicResumeFile } from "../services/profile.js";
import { updateProfile } from "../services/profile-update.js";
import { OneTimeToken, Session } from "../models/tokens.js";
import { User } from "../models/user.js";
import { checkSend, unsupportedClaims } from "../shared/gate.js";
import type { Application as AppShape } from "../shared/types.js";

export const dataRouter = Router();
dataRouter.use(requireAuth);

const uid = (req: Request): Types.ObjectId => req.user!._id;
const text = (max: number) => z.string().trim().max(max);

/* ---------- Everything the app needs on load ---------- */
dataRouter.get("/bootstrap", async (req, res) => {
  const userId = uid(req);
  await syncDrafts(userId, await getProfile(userId)); // flags drafts whose resume lines changed
  const [profile, prefs, jobs, apps, log, sentToday, profileDoc, sampleData] = await Promise.all([
    getProfile(userId),
    Preferences.findOne({ userId }),
    visibleJobs(userId),
    Application.find({ userId }).sort({ draftedAt: -1 }),
    LogEntry.find({ userId }).sort({ at: -1 }).limit(200),
    countSentToday(userId),
    Profile.findOne({ userId }).select("resumeFile"),
    hasSampleData(userId),
  ]);
  res.json({ profile, prefs, jobs, apps, log, sentToday, resumeFile: publicResumeFile(profileDoc?.resumeFile), sampleData });
});

/* ---------- Profile ---------- */
const profileBody = z
  .object({
    name: text(100),
    headline: text(160),
    email: z.union([z.literal(""), z.email("Enter a valid email.").max(254)]),
    phone: z.string().trim().max(40).regex(/^[0-9+()\-.\s]*$/, "Use digits, spaces and + ( ) - only."),
    location: text(120),
    link: text(300),
    skills: z.array(text(60).min(1)).max(60),
    experience: z
      .array(
        z.object({
          id: text(40),
          title: text(120),
          company: text(120),
          location: text(120),
          dates: text(60),
          lines: z.array(z.object({ ref: text(12), text: text(500) }).strict()).max(30),
        }).strict(),
      )
      .max(30),
    education: z.array(z.object({ degree: text(160), school: text(160), dates: text(60), ref: text(12).optional(), note: text(300).optional() }).strict()).max(10),
  })
  .strict()
  .refine((p) => JSON.stringify(p).length <= 60_000, "Your profile is too long.");

dataRouter.put("/profile", validate({ body: profileBody }), async (req, res) => {
  res.json(await updateProfile(uid(req), req.body));
});

/** Removes the made-up demo resume, jobs, drafts and history. The user's own data stays. */
dataRouter.post("/sample/clear", async (req, res) => {
  await clearSampleData(uid(req));
  res.status(204).end();
});

/* ---------- Preferences ---------- */
const prefsBody = z
  .object({
    roles: z.array(text(80).min(1)).max(20),
    locations: z.array(text(80).min(1)).max(20),
    remote: z.boolean(),
    salaryMin: z.number().int().min(0).max(10_000_000),
    sources: z.object({ Naukri: z.boolean(), Adzuna: z.boolean(), Jooble: z.boolean() }), // unknown (retired) sites are dropped
    dailyCap: z.number().int().min(1, "At least 1 a day.").max(25, "At most 25 a day."),
    provider: z.enum(["claude", "local", "off"]),
    searchTime: z.string().regex(/^(1[0-2]|[1-9]):[0-5]\d (AM|PM)$/, "Use a time like 7:00 AM."),
    // Settings from older versions, ignored.
    country: z.unknown().optional(),
    companies: z.unknown().optional(),
    lastSearchAt: z.unknown().optional(), // read-only; accepted so the client can send prefs back as received
  })
  .strict()
  .transform(({ lastSearchAt: _l, country: _c, companies: _co, ...rest }) => rest);

dataRouter.put("/preferences", validate({ body: prefsBody }), async (req, res) => {
  const prefs = await Preferences.findOneAndUpdate({ userId: uid(req) }, { $set: req.body }, { returnDocument: "after", upsert: true, runValidators: true });
  res.json({ prefs });
});

/* ---------- Applications ---------- */
async function ownApp(req: Request, id: string) {
  const app = await Application.findOne({ _id: id, userId: uid(req) });
  if (!app) throw notFound("Application");
  return app;
}

/** Add a job by hand, e.g. one with a recruiter's email address. */
const webUrl = z.url({ protocol: /^https?$/, error: "Enter a full link, starting with https://" }).max(2000);
const jobBody = z
  .object({
    title: text(160).min(1, "Enter the job title."),
    company: text(120).min(1, "Enter the company."),
    location: text(160).default(""),
    url: webUrl.optional(),
    recipient: z.email("Enter a valid email.").max(254).optional(),
    description: text(20_000).default(""),
  })
  .strict()
  .refine((j) => j.url || j.recipient, { message: "Add an email address or a link, so there's a way to apply.", path: ["recipient"] });

dataRouter.post("/jobs", validate({ body: jobBody }), async (req, res) => {
  try {
    const job = (await addManualJob(uid(req), req.body)).toJSON() as unknown as Record<string, unknown>;
    delete job.postingText;
    res.status(201).json({ job });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw conflict("You've already added this job.", "job_exists");
    throw e;
  }
});

/** Create a draft for a job: written by Gemini and fact-checked when AI is on, else from resume lines (services/drafting.ts). */
dataRouter.post("/jobs/:id/draft", validate({ params: idParams }), async (req, res) => {
  const userId = uid(req);
  const job = await Job.findOne({ _id: req.params.id, userId });
  if (!job) throw notFound("Job");
  if (await Application.exists({ userId, jobId: job._id })) throw conflict("There's already a draft for this job.", "draft_exists");
  const [profile, prefs] = await Promise.all([getProfile(userId), Preferences.findOne({ userId })]);
  const draft = await buildDraft(job, profile, prefs?.provider ?? "claude");

  try {
    const app = await Application.create({
      userId,
      jobId: job._id,
      // Every letter is reviewed first. Jobs we can't email are handed to the user on approval.
      status: "drafted",
      method: job.applyVia === "manual" ? "form" : job.applyVia,
      ...draft.fields,
      writer: draft.writer,
      answers: [],
    });
    res.status(201).json({ app, writer: draft.writer, notice: draft.notice });
  } catch (e) {
    // Two clicks raced while the AI was writing: the other one already saved a draft.
    if ((e as { code?: number }).code === 11000) throw conflict("There's already a draft for this job.", "draft_exists");
    throw e;
  }
});

/** Write the letter again, e.g. after adding evidence to the profile. Replaces the user's edits. */
dataRouter.post("/applications/:id/rewrite", validate({ params: idParams }), async (req, res) => {
  const userId = uid(req);
  const app = await ownApp(req, req.params.id as string);
  if (app.status !== "drafted") throw conflict("Only drafts can be rewritten.");
  const [job, profile, prefs] = await Promise.all([Job.findOne({ _id: app.jobId, userId }), getProfile(userId), Preferences.findOne({ userId })]);
  if (!job) throw notFound("Job");
  const draft = await buildDraft(job, profile, prefs?.provider ?? "claude", { noFallback: true });
  const updated = await Application.findOneAndUpdate(
    { _id: app._id, userId, status: "drafted" },
    { $set: { ...draft.fields, writer: draft.writer, draftedAt: new Date(), answers: [] }, $unset: { uncheckedAccepted: 1 } },
    { returnDocument: "after" },
  );
  if (!updated) throw conflict("Only drafts can be rewritten.");
  res.json({ app: updated, writer: draft.writer, notice: draft.notice });
});

/** Fact-check again every sentence that is flagged or was edited without a check. */
dataRouter.post("/applications/:id/recheck", validate({ params: idParams }), async (req, res) => {
  const app = await ownApp(req, req.params.id as string);
  if (app.status !== "drafted") throw conflict("Only drafts can be checked.");
  const ids = app.paragraphs.flatMap((p) => p.sentences).filter((s) => s.cite.kind === "none" || s.cite.kind === "unchecked").map((s) => s.id);
  await checkSentences(uid(req), app._id, ids);
  res.json({ app: await ownApp(req, req.params.id as string) });
});

const sentenceParams = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/i), sentenceId: z.string().min(1).max(40) }).strict();

dataRouter.delete("/applications/:id/sentences/:sentenceId", validate({ params: sentenceParams }), async (req, res) => {
  const app = await ownApp(req, req.params.id as string);
  if (app.status !== "drafted") throw conflict("Only drafts can be edited.");
  const sentenceId = req.params.sentenceId as string;
  if (!app.paragraphs.some((p) => p.sentences.some((s) => s.id === sentenceId))) throw notFound("Sentence");
  // One atomic $pull that returns the updated draft. (DocumentArray.pull() matches by _id, and
  // sentences have none, so it removed the sentence in MongoDB but sent back the old draft.)
  const updated = await Application.findOneAndUpdate(
    { _id: app._id, userId: uid(req), status: "drafted" },
    { $pull: { "paragraphs.$[].sentences": { id: sentenceId } } },
    { returnDocument: "after" },
  );
  if (!updated) throw conflict("Only drafts can be edited.");
  res.json({ app: updated });
});

dataRouter.patch(
  "/applications/:id/sentences/:sentenceId",
  validate({ params: sentenceParams, body: z.object({ text: z.string().trim().min(1, "A sentence can't be empty.").max(2000) }).strict() }),
  async (req, res) => {
    const app = await ownApp(req, req.params.id as string);
    if (app.status !== "drafted") throw conflict("Only drafts can be edited.");
    const s = app.paragraphs.flatMap((p) => p.sentences).find((x) => x.id === req.params.sentenceId);
    if (!s) throw notFound("Sentence");
    if (s.text === req.body.text) return res.json({ app });
    // Saved as "not checked" first, so the new wording is never shown under the old citation.
    const saved = await saveEditedSentence(uid(req), app._id, s.id, req.body.text);
    if (!saved) throw conflict("Only drafts can be edited.");
    let notice: string | undefined;
    try {
      await checkSentences(uid(req), app._id, [s.id]);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error("[recheck]", (e as Error).message);
      notice = e instanceof HttpError ? e.message : "The fact-checker had a problem.";
    }
    res.json({ app: await ownApp(req, req.params.id as string), notice });
  },
);

/** The approval gate, enforced on the server. The client's checkbox values are re-checked here. */
dataRouter.post(
  "/applications/:id/approve",
  validate({ params: idParams, body: z.object({ userConfirmed: z.literal(true), attested: z.boolean(), acceptUnchecked: z.boolean().optional() }).strict() }),
  async (req, res) => {
    const userId = uid(req);
    await syncDrafts(userId, await getProfile(userId)); // every cited line must still say what it said
    const app = await ownApp(req, req.params.id as string);
    const [prefs, sentToday] = await Promise.all([Preferences.findOne({ userId }), countSentToday(userId)]);
    const dailyCap = prefs?.dailyCap ?? 10;

    const gate = checkSend(app.toJSON() as unknown as AppShape, { userConfirmed: req.body.userConfirmed, attested: req.body.attested, acceptUnchecked: req.body.acceptUnchecked, sentToday, dailyCap });
    if (!gate.ok) throw new HttpError(422, "gate_blocked", gate.reason, { unsupported: unsupportedClaims(app.toJSON() as unknown as AppShape).length });

    // Forms (and email postings without an address) are handed back to the user, not sent, so the
    // daily cap doesn't apply to them.
    const job = await Job.findOne({ _id: app.jobId, userId }).select("recipient");
    const handoff = app.method === "form" || !job?.recipient;

    if (gate.outcome === "queue" && !handoff) {
      // Over today's cap: approved now, sent by the dispatcher (services/dispatch.ts) when there's room.
      const queued = await Application.findOneAndUpdate(
        { _id: app._id, userId, status: { $in: ["drafted", "approved"] } },
        { $set: { status: "approved", approvedAt: app.approvedAt ?? new Date(), uncheckedAccepted: req.body.acceptUnchecked === true } },
        { returnDocument: "after" },
      );
      if (!queued) throw conflict("This application was already handled.");
      return res.json({ app: queued, outcome: "queue", sentToday });
    }

    // Atomic: only a draft/approved application can become sent, so a double click can't send twice.
    const result = await markSent(app._id, userId);
    if (!result) throw conflict("This application was already handled.");
    res.json({ app: result.app, outcome: result.outcome, sentToday: result.outcome === "send" ? sentToday + 1 : sentToday, log: result.log });
  },
);

const transition = (from: AppShape["status"][], set: (body: { reason?: string }) => Record<string, unknown>, unset: string[] = []) =>
  async (req: Request, res: Response) => {
    const update: { $set: Record<string, unknown>; $unset?: Record<string, 1> } = { $set: set((req.body ?? {}) as { reason?: string }) };
    if (unset.length) update.$unset = Object.fromEntries(unset.map((k) => [k, 1 as const]));
    const app = await Application.findOneAndUpdate({ _id: String(req.params.id), userId: uid(req), status: { $in: from } }, update, { returnDocument: "after" });
    if (!app) throw conflict("That action isn't possible for this application now.");
    res.json({ app });
  };

dataRouter.post("/applications/:id/cancel", validate({ params: idParams }), transition(["approved"], () => ({ status: "drafted" }), ["approvedAt", "uncheckedAccepted"]));
dataRouter.post("/applications/:id/reject", validate({ params: idParams, body: z.object({ reason: text(300).optional() }).strict() }), transition(["drafted", "approved"], (b) => ({ status: "rejected", ...(b.reason ? { rejectReason: b.reason } : {}) }), ["approvedAt", "uncheckedAccepted"]));
dataRouter.post("/applications/:id/restore", validate({ params: idParams }), transition(["rejected"], () => ({ status: "drafted" }), ["rejectReason"]));
dataRouter.post("/applications/:id/mark-applied", validate({ params: idParams }), async (req, res) => {
  const r = await markAppliedByHand(req.params.id as string, uid(req));
  if (!r) throw conflict("That action isn't possible for this application now.");
  res.json(r);
});

/* ---------- Download everything (data portability) ---------- */
dataRouter.get("/export", async (req, res) => {
  const userId = uid(req);
  const [profile, prefs, jobs, apps, log, mailbox, profileDoc] = await Promise.all([
    getProfile(userId),
    Preferences.findOne({ userId }),
    Job.find({ userId }).sort({ foundAt: -1 }),
    Application.find({ userId }).sort({ draftedAt: -1 }),
    LogEntry.find({ userId }).sort({ at: -1 }),
    publicMailbox(userId),
    Profile.findOne({ userId }).select("resumeFile"),
  ]);
  const stamp = new Date().toISOString().slice(0, 10);
  res.set("Cache-Control", "no-store");
  res.attachment(`applypilot-data-${stamp}.json`);
  res.json({ exportedAt: new Date().toISOString(), account: req.user, profile, resumeFile: profileDoc?.resumeFile ?? null, preferences: prefs, mailbox, jobs, applications: apps, activityLog: log });
});

/* ---------- Delete everything (one button) ---------- */
dataRouter.delete(
  "/account",
  validate({ body: z.object({ confirm: z.literal("DELETE MY DATA", { error: 'Type "DELETE MY DATA" to confirm.' }) }).strict() }),
  async (req, res) => {
    const userId = uid(req);
    await Promise.all([
      Application.deleteMany({ userId }),
      Job.deleteMany({ userId }),
      LogEntry.deleteMany({ userId }),
      Profile.deleteMany({ userId }),
      Preferences.deleteMany({ userId }),
      MailAccount.deleteMany({ userId }),
      OneTimeToken.deleteMany({ userId }),
    ]);
    await revokeAllSessions(userId);
    await Session.deleteMany({ userId });
    await User.deleteOne({ _id: userId });
    clearRefreshCookie(res);
    res.status(204).end();
  },
);
