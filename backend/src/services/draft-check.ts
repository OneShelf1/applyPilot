/**
 * Keeps drafts honest after they're written.
 *
 *  - syncDrafts: every resume citation carries a fingerprint of the line it was checked against.
 *    If that line has changed or gone, the sentence is flagged, which blocks approval. An approved
 *    letter still waiting in the queue goes back to Drafted.
 *  - checkSentences: re-runs the fact-checker on sentences the user edited, or that were flagged.
 */
import type { Types } from "mongoose";
import { aiReady, traceSentences } from "../lib/ai.js";
import { HttpError } from "../lib/errors.js";
import { Application, Job, Preferences } from "../models/app-data.js";
import { fingerprint, resumeLines } from "../shared/resume.js";
import type { Citation, Profile } from "../shared/types.js";
import { getProfile } from "./profile.js";

type StoredCite = Citation & { src?: string };
interface StoredSentence { id: string; text: string; cite: StoredCite }
interface StoredParagraph { id: string; sentences: StoredSentence[] }

/** Re-checks every open draft's citations against the resume as it is now. Returns how many drafts were newly flagged. */
export async function syncDrafts(userId: Types.ObjectId, profile: Profile | null) {
  const lines = resumeLines(profile);
  const hashOf = new Map(lines.map((l) => [l.ref, fingerprint(l.text)]));
  const refOf = new Map(lines.map((l) => [fingerprint(l.text), l.ref]));
  const asWritten = new Map((profile?.experience ?? []).flatMap((e) => e.lines.map((l) => [l.ref, l.text] as const)));

  let flaggedDrafts = 0;
  const apps = await Application.find({ userId, status: { $in: ["drafted", "approved"] } }).lean();
  for (const app of apps) {
    let changed = false;
    let flagged = false;
    const recheck = (s: StoredSentence): StoredSentence => {
      if (s.cite.kind !== "resume") return s;
      const { ref } = s.cite;
      const now = hashOf.get(ref);
      // Drafts from before fingerprints: only a word-for-word resume line can be trusted as is.
      const src = s.cite.src ?? (now && asWritten.get(ref) === s.text ? now : undefined);
      if (src && src === now) {
        if (s.cite.src) return s;
        changed = true;
        return { ...s, cite: { kind: "resume", ref, src } };
      }
      changed = true;
      const moved = src && refOf.get(src);
      if (moved) return { ...s, cite: { kind: "resume", ref: moved, src } };
      flagged = true;
      const note = !src
        ? "This draft is from before ApplyPilot tracked sources, so this sentence needs checking again."
        : now
          ? `Resume line ${ref} has changed since this was written.`
          : `Resume line ${ref} is no longer on your resume.`;
      return { ...s, cite: { kind: "none", note } };
    };
    const paragraphs = (app.paragraphs as unknown as StoredParagraph[]).map((p) => ({ ...p, sentences: p.sentences.map(recheck) }));
    if (!changed) continue;
    // Skipped if the draft changed in the meantime; it's checked again before any approval or send.
    const r = await Application.updateOne(
      { _id: app._id, userId, status: app.status, updatedAt: app.updatedAt },
      { $set: { paragraphs, ...(flagged ? { status: "drafted" } : {}) }, ...(flagged ? { $unset: { approvedAt: 1, uncheckedAccepted: 1 } } : {}) },
    );
    if (flagged && r.modifiedCount) flaggedDrafts++;
  }
  return flaggedDrafts;
}

/** Writes a citation only if the sentence still says what was checked, so a slow check can't approve newer text. */
const setCite = (userId: Types.ObjectId, appId: unknown, s: { id: string; text: string }, cite: StoredCite) =>
  Application.updateOne(
    { _id: appId, userId, status: "drafted" },
    { $set: { "paragraphs.$[].sentences.$[s].cite": cite } },
    { arrayFilters: [{ "s.id": s.id, "s.text": s.text }] },
  );

/** Saves the user's wording. It loses its citation at once and counts as unchecked until a check passes. */
export const saveEditedSentence = (userId: Types.ObjectId, appId: unknown, sentenceId: string, text: string) =>
  Application.findOneAndUpdate(
    { _id: appId, userId, status: "drafted" },
    { $set: { "paragraphs.$[].sentences.$[s].text": text, "paragraphs.$[].sentences.$[s].cite": { kind: "unchecked", note: "Edited by you, not fact-checked." } }, $unset: { uncheckedAccepted: 1 } },
    { arrayFilters: [{ "s.id": sentenceId }], returnDocument: "after" },
  );

/** Fact-checks the given sentences against the whole resume and the posting. Throws if the AI can't be used. */
export async function checkSentences(userId: Types.ObjectId, appId: unknown, ids: string[]) {
  const app = await Application.findOne({ _id: appId, userId, status: "drafted" });
  if (!app) return;
  const wanted = app.paragraphs.flatMap((p) => p.sentences).filter((s) => ids.includes(s.id)).map((s) => ({ id: s.id, text: s.text }));
  if (!wanted.length) return;
  const [profile, prefs, job] = await Promise.all([getProfile(userId), Preferences.findOne({ userId }), Job.findOne({ _id: app.jobId, userId })]);
  const lines = resumeLines(profile);
  const cite = (ref: string): StoredCite => ({ kind: "resume", ref, src: fingerprint(lines.find((l) => l.ref === ref)!.text) });

  // A sentence that is a resume line word for word needs no AI.
  const same = (a: string, b: string) => a.replace(/[\s.]+$/, "").trim().toLowerCase() === b.replace(/[\s.]+$/, "").trim().toLowerCase();
  const raw = (profile?.experience ?? []).flatMap((e) => e.lines);
  const rest: typeof wanted = [];
  for (const s of wanted) {
    const line = raw.find((l) => same(l.text, s.text));
    if (line) await setCite(userId, app._id, s, cite(line.ref));
    else rest.push(s);
  }
  if (!rest.length) return;

  if ((prefs?.provider ?? "claude") !== "claude") throw new HttpError(503, "ai_off", "AI is off in your preferences, so edits can't be fact-checked.");
  if (!aiReady()) throw new HttpError(503, "ai_not_configured", "AI isn't set up on this server, so edits can't be fact-checked.");
  const posting = job ? [`${job.title} at ${job.company}`, job.about, ...(job.requirements ?? []).map((r) => r.text)].filter(Boolean).join("\n") : "";
  const verdicts = await traceSentences(rest, [...lines, ...(posting ? [{ ref: "JD", text: posting }] : [])]);
  for (const s of rest) {
    const v = verdicts.get(s.id);
    if (!v) continue; // no answer for this one: it stays as it was
    const ref = v.source.trim().toUpperCase();
    const line = lines.find((l) => l.ref.toUpperCase() === ref);
    await setCite(userId, app._id, s, line ? cite(line.ref) : ref === "JD" && posting ? { kind: "posting" } : { kind: "none", note: v.note.slice(0, 300) || "No line on your resume supports this." });
  }
}
