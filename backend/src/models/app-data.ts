/**
 * The user's ApplyPilot data. Shapes mirror frontend/src/lib/types.ts; every document is owned
 * by one user and every query filters by userId.
 */
import { Schema, Types, model } from "mongoose";

const owner = { type: Types.ObjectId, ref: "User", required: true, index: true } as const;

function toClient(_doc: unknown, ret: Record<string, unknown>) {
  ret.id = String(ret._id);
  delete ret._id;
  delete ret.__v;
  delete ret.userId;
  for (const k of ["jobId", "appId"]) if (ret[k]) ret[k] = String(ret[k]);
  return ret;
}
const json = { toJSON: { transform: toClient } };

/* ---------- Profile (the parsed resume), encrypted at rest ---------- */
// The whole resume (contact details, experience, education) is one AES-256-GCM blob, so a copy of
// the database alone reveals nothing. Read and write it through services/profile.ts.
const profileSchema = new Schema(
  {
    userId: { ...owner, unique: true },
    enc: { type: String, required: true },
    /** The uploaded resume PDF itself, AES-256-GCM encrypted. Attached to emailed applications. */
    pdfEnc: { type: String, select: false },
    /** `status` says whether the AI read this file into the profile (not just that the file is stored). */
    resumeFile: { name: String, size: Number, uploadedAt: Date, status: { type: String, enum: ["reading", "read", "failed", "unread"] }, startedAt: Date, error: String },
    /** Highest resume-line number ever used, so a removed line's number is never given to another line. */
    lineSeq: { type: Number, default: 1 },
  },
  { timestamps: true },
);
export const Profile = model("Profile", profileSchema);

/* ---------- Preferences ---------- */
const preferencesSchema = new Schema(
  {
    userId: { ...owner, unique: true },
    roles: { type: [String], default: [] },
    locations: { type: [String], default: [] },
    remote: { type: Boolean, default: true },
    salaryMin: { type: Number, default: 0, min: 0 },
    sources: { Naukri: { type: Boolean, default: true }, Adzuna: { type: Boolean, default: true }, Jooble: { type: Boolean, default: true } },
    dailyCap: { type: Number, default: 10, min: 1, max: 25 },
    provider: { type: String, enum: ["claude", "local", "off"], default: "claude" },
    searchTime: { type: String, default: "7:00 AM" },
    lastSearchAt: Date,
  },
  { timestamps: true, ...json },
);
export const Preferences = model("Preferences", preferencesSchema);

/* ---------- Jobs ---------- */
const jobSchema = new Schema(
  {
    userId: owner,
    title: { type: String, required: true },
    company: { type: String, required: true },
    location: String,
    salary: String,
    source: { type: String, enum: ["Naukri", "Adzuna", "Jooble", "Manual", /* no longer searched: */ "Greenhouse", "Lever"], required: true },
    foundAt: { type: Date, default: Date.now },
    score: { type: Number, min: 0, max: 100 },
    matched: [String],
    gaps: [String],
    reason: String,
    applyVia: { type: String, enum: ["email", "form", "manual"], required: true },
    manualReason: String,
    applyUrl: String,
    recipient: String,
    about: String,
    requirements: [{ text: String, matched: Boolean, _id: false }],
    /** The posting's id at its source, so a daily search never adds the same job twice. */
    externalId: String,
    /** The posting's plain text, kept so scores can be redone when the user's skills change. */
    postingText: { type: String, select: false },
    /** Part of the made-up demo data (SEED_DEMO_DATA or npm run seed:demo). */
    sample: Boolean,
  },
  { timestamps: true, ...json },
);
jobSchema.index({ userId: 1, score: -1 });
jobSchema.index({ userId: 1, source: 1, externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: "string" } } });
export const Job = model("Job", jobSchema);

/* ---------- Applications (drafts) ---------- */
const citeSchema = new Schema({ kind: { type: String, enum: ["resume", "posting", "profile", "unchecked", "none"], required: true }, ref: String, label: String, note: String, /** Fingerprint of the resume line as it read when this sentence was checked. */ src: String }, { _id: false });
const sentenceSchema = new Schema({ id: { type: String, required: true }, text: { type: String, required: true, maxlength: 2000 }, cite: { type: citeSchema, required: true } }, { _id: false });
const applicationSchema = new Schema(
  {
    userId: owner,
    jobId: { type: Types.ObjectId, ref: "Job", required: true },
    status: { type: String, enum: ["drafted", "approved", "sent", "rejected", "manual"], required: true },
    method: { type: String, enum: ["email", "form", "manual"], required: true },
    draftedAt: { type: Date, default: Date.now },
    /** Who wrote the letter: AI (stored as "claude", fact-checked), the user's resume lines as written, or the sample data. */
    writer: { type: String, enum: ["claude", "resume", "sample"] },
    greeting: String,
    paragraphs: [{ id: String, sentences: [sentenceSchema], _id: false }],
    signoff: String,
    answers: [{ id: String, question: String, answer: String, cite: citeSchema, _id: false }],
    approvedAt: Date,
    sentAt: { type: Date, index: true },
    rejectReason: { type: String, maxlength: 300 },
    /** The user vouched for edited sentences the fact-checker couldn't check. */
    uncheckedAccepted: Boolean,
    /** The user submitted it themselves ("Mark applied"): never counted toward the daily cap. */
    appliedByHand: Boolean,
  },
  { timestamps: true, ...json },
);
applicationSchema.index({ userId: 1, jobId: 1 }, { unique: true }); // one application per job
export const Application = model("Application", applicationSchema);

/* ---------- Activity log (append-only) ---------- */
const logSchema = new Schema(
  {
    userId: owner,
    at: { type: Date, default: Date.now },
    appId: { type: Types.ObjectId, ref: "Application" },
    kind: { type: String, enum: ["sent", "blocked", "failed", "cap"], required: true },
    method: { type: String, enum: ["email", "form"], required: true },
    detail: String,
    approval: String,
    receipt: String,
  },
  { timestamps: true, ...json },
);
logSchema.index({ userId: 1, at: -1 });
export const LogEntry = model("LogEntry", logSchema);

/* ---------- The user's own mailbox, for sending applications ---------- */
const mailAccountSchema = new Schema(
  {
    userId: { ...owner, unique: true },
    host: { type: String, required: true },
    port: { type: Number, required: true },
    secure: { type: Boolean, default: false },
    user: { type: String, required: true },
    /** The SMTP (app) password, AES-256-GCM encrypted. Never returned to the browser. */
    passEnc: { type: String, required: true, select: false },
    fromName: String,
    verifiedAt: Date,
  },
  { timestamps: true },
);
export const MailAccount = model("MailAccount", mailAccountSchema);
