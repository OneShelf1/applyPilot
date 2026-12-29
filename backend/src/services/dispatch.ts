/**
 * Sending, and the queue for approvals that went over the daily cap.
 *
 * An application the user approves while under their cap is sent at once (routes/data.ts). One
 * approved after the cap is reached stays "approved" and is sent here, oldest approval first, as
 * soon as there's room again (normally just after midnight). Every send goes through markSent,
 * which is atomic, so the route and the dispatcher can never send the same application twice.
 */
import { Types } from "mongoose";
import { Application, Job, LogEntry, Preferences } from "../models/app-data.js";
import { User } from "../models/user.js";
import { HttpError } from "../lib/errors.js";
import { emailApplication, isDemoAddress } from "./mailbox.js";
import { getProfile } from "./profile.js";
import { checkSend, uncheckedClaims } from "../shared/gate.js";
import { syncDrafts } from "./draft-check.js";
import type { Application as AppShape } from "../shared/types.js";

export function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Only emails ApplyPilot sent. Applications the user submits themselves never use up the cap. */
export const countSentToday = (userId: Types.ObjectId) =>
  Application.countDocuments({ userId, status: "sent", method: "email", appliedByHand: { $ne: true }, sentAt: { $gte: startOfToday() } });

const timeLabel = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export type SendOutcome = "send" | "handoff";

/**
 * Sends one approved application. Claims it atomically first (so a double click or the queue can
 * never send twice), then:
 *  - email to a real address → sent from the user's mailbox, resume attached;
 *  - email to a sample address (example.com, *.test, ...) → recorded only, never emailed;
 *  - a form, or an email posting with no address → handed back to the user to submit themselves.
 * If the email fails, the application goes back to Drafted and the failure is logged.
 * Returns null if the application was already handled.
 */
export async function markSent(appId: Types.ObjectId, userId: Types.ObjectId, opts: { queued?: boolean } = {}) {
  const now = new Date();
  const current = await Application.findOne({ _id: appId, userId });
  if (!current || !["drafted", "approved"].includes(current.status) || current.method === "manual") return null;
  const [user, job, profile] = await Promise.all([User.findById(userId), Job.findOne({ _id: current.jobId, userId }), getProfile(userId)]);
  const approvedAt = current.approvedAt ?? now;
  const unchecked = uncheckedClaims(current.toJSON() as unknown as AppShape).length;
  const checked = unchecked ? `${unchecked} sentence${unchecked > 1 ? "s" : ""} edited by you, not fact-checked` : current.writer === "claude" ? "fact-check passed" : "every claim cites your resume";
  const approval = opts.queued
    ? `Approved by you at ${timeLabel(approvedAt)} · sent from the queue at ${timeLabel(now)} · ${checked}`
    : `Approved by you at ${timeLabel(now)} · ${checked}`;

  // Forms (and email postings without an address) can't be submitted for the user: hand them back.
  if (current.method === "form" || !job?.recipient) {
    const handed = await Application.findOneAndUpdate(
      { _id: appId, userId, status: { $in: ["drafted", "approved"] } },
      { $set: { status: "manual", approvedAt } },
      { returnDocument: "after" },
    );
    if (!handed) return null;
    const log = await LogEntry.create({
      userId, at: now, appId, kind: "blocked", method: current.method === "form" ? "form" : "email",
      detail: current.method === "form" ? "Submit it yourself on the employer's site" : "No email address on this posting: apply on the employer's site",
      approval: `Approved by you at ${timeLabel(approvedAt)} · handed to you`,
      receipt: "Nothing was submitted automatically",
    });
    return { app: handed, log, outcome: "handoff" as SendOutcome };
  }

  const demo = isDemoAddress(job.recipient);
  // Claim it: only one caller can move it to "sent".
  const claimed = await Application.findOneAndUpdate(
    { _id: appId, userId, status: { $in: ["drafted", "approved"] } },
    { $set: { status: "sent", approvedAt, sentAt: now } },
    { returnDocument: "after" },
  );
  if (!claimed) return null;

  let receipt: string;
  let detail: string;
  if (demo) {
    detail = `Sample address ${job.recipient}: recorded, not emailed`;
    receipt = "Demo · no email left ApplyPilot";
  } else {
    try {
      const r = await emailApplication(userId, claimed, job, profile?.name || user?.name || "");
      detail = `Email from ${r.from} to ${job.recipient}${r.attached ? " · resume attached" : ""}`;
      receipt = `Message ID ${r.messageId}`;
    } catch (e) {
      // Back to Drafted (not Approved), so the queue doesn't retry a broken mailbox every minute.
      // The user fixes the problem and approves again.
      await Application.updateOne({ _id: appId, userId, status: "sent" }, { $set: { status: "drafted" }, $unset: { sentAt: 1, approvedAt: 1, uncheckedAccepted: 1 } });
      await LogEntry.create({
        userId, at: now, appId, kind: "failed", method: "email",
        detail: `Email to ${job.recipient} failed: ${(e as Error).message.slice(0, 200)}`,
        approval: `Approved by you at ${timeLabel(approvedAt)} · moved back to Drafted`,
        receipt: "Nothing was sent",
      });
      throw e instanceof HttpError ? e : new HttpError(502, "send_failed", `Couldn't send the email: ${(e as Error).message.slice(0, 200)}`);
    }
  }
  const log = await LogEntry.create({ userId, at: now, appId: claimed._id, kind: "sent", method: "email", detail, approval, receipt });
  return { app: claimed, log, outcome: "send" as SendOutcome };
}

/** "Mark applied": the user submitted it themselves. Logged, but not a send, so the cap is untouched. */
export async function markAppliedByHand(appId: string, userId: Types.ObjectId) {
  const now = new Date();
  const app = await Application.findOneAndUpdate(
    { _id: appId, userId, status: "manual" },
    { $set: { status: "sent", sentAt: now, appliedByHand: true } },
    { returnDocument: "after" },
  );
  if (!app) return null;
  const job = await Job.findOne({ _id: app.jobId, userId });
  const log = await LogEntry.create({
    userId, at: now, appId: app._id, kind: "sent", method: "form",
    detail: `You applied to ${job?.company ?? "the employer"} yourself`,
    approval: `Marked applied by you at ${timeLabel(now)}`,
    receipt: "Applied by you",
  });
  return { app, log };
}

/** Sends one user's queued approvals while they're under today's cap. Returns how many were sent. */
export async function dispatchQueued(userId: Types.ObjectId) {
  const prefs = await Preferences.findOne({ userId });
  const cap = prefs?.dailyCap ?? 10;
  let room = cap - (await countSentToday(userId));
  if (room <= 0) return 0;
  // Anything whose resume lines changed since approval goes back to Drafted instead of out.
  await syncDrafts(userId, await getProfile(userId));

  const queued = await Application.find({ userId, status: "approved" }).sort({ approvedAt: 1 }).limit(room);
  let sent = 0;
  for (const app of queued) {
    if (room <= 0) break;
    // Re-check the gate: the user confirmed and attested when they approved it.
    const gate = checkSend(app.toJSON() as unknown as AppShape, { userConfirmed: true, attested: true, acceptUnchecked: app.uncheckedAccepted === true, sentToday: cap - room, dailyCap: cap });
    if (!gate.ok || gate.outcome !== "send") continue;
    try {
      const r = await markSent(app._id, userId, { queued: true });
      if (r?.outcome === "send") {
        sent++;
        room--;
      }
    } catch (e) {
      // Already logged on the application; leave it approved and stop for this user this round.
      console.error(`[dispatch] app ${app._id}:`, (e as Error).message);
      break;
    }
  }
  return sent;
}

/** Runs the queue for every user who has approvals waiting. */
export async function dispatchAll() {
  const userIds = (await Application.distinct("userId", { status: "approved" })) as Types.ObjectId[];
  let total = 0;
  for (const id of userIds) {
    try {
      total += await dispatchQueued(id);
    } catch (e) {
      console.error(`[dispatch] user ${id}:`, (e as Error).message);
    }
  }
  return total;
}

/** Starts the background queue. Returns a stop function. */
export function startDispatcher(everyMs = 60_000) {
  let running = false;
  const tick = async () => {
    if (running) return; // never overlap runs
    running = true;
    try {
      const n = await dispatchAll();
      if (n) console.log(`[dispatch] sent ${n} queued application${n > 1 ? "s" : ""}`);
    } catch (e) {
      console.error("[dispatch]", (e as Error).message);
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(tick, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
