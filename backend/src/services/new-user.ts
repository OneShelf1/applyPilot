import { Types } from "mongoose";
import { env } from "../config/env.js";
import { Application, Job, LogEntry, Preferences } from "../models/app-data.js";
import { fingerprint, resumeLines } from "../shared/resume.js";
import type { Profile } from "../shared/types.js";
import { emptyProfile, getProfile, saveProfile } from "./profile.js";
import { updateProfile } from "./profile-update.js";
import type { UserDoc } from "../models/user.js";
import * as demo from "../seed/demo-data.js";

/** Every account gets a profile and default preferences; optionally the sample jobs and drafts. */
export async function setupNewUser(user: UserDoc) {
  const userId = user._id;
  await saveProfile(userId, emptyProfile(user.name, user.email));
  await Preferences.create({ userId });
  if (env.SEED_DEMO_DATA) await seedDemoData(userId, user);
}

export async function seedDemoData(userId: Types.ObjectId, user?: Pick<UserDoc, "name" | "email">) {
  // Sample resume, but with the real account's name and email.
  await saveProfile(userId, { ...demo.profile, name: user?.name || demo.profile.name, email: user?.email || demo.profile.email });
  await Preferences.updateOne({ userId }, { $set: demo.preferences }, { upsert: true });

  const jobIds = new Map<string, Types.ObjectId>();
  const jobs = await Job.insertMany(
    demo.jobs.map(({ id, ...j }) => {
      const _id = new Types.ObjectId();
      jobIds.set(id, _id);
      return { ...j, _id, userId, sample: true };
    }),
  );

  const sources = new Map(resumeLines(demo.profile).map((l) => [l.ref, fingerprint(l.text)]));
  await Application.insertMany(
    demo.applications.map(({ id: _id, jobId, ...a }) => {
      const paragraphs = a.paragraphs.map((p) => ({ ...p, sentences: p.sentences.map((s) => (s.cite.kind === "resume" ? { ...s, cite: { ...s.cite, src: sources.get(s.cite.ref) } } : s)) }));
      // Sign the sample letters with the account's name, not the sample resume's.
      const signoff = user?.name ? a.signoff.replace(demo.profile.name, user.name) : a.signoff;
      return { ...a, paragraphs, signoff, writer: "sample", userId, jobId: jobIds.get(jobId) };
    }),
  );

  return jobs.length;
}

/* ---------- Finding and clearing the demo data ---------- */

// Accounts seeded before jobs were marked `sample` are recognised by the made-up job itself.
const sampleJobs = (userId: Types.ObjectId) => ({
  userId,
  $or: [{ sample: true }, { externalId: { $exists: false }, $or: demo.jobs.map((j) => ({ title: j.title, company: j.company })) }],
});
const demoLines = new Set(demo.profile.experience.flatMap((e) => e.lines.map((l) => l.text)));
const isDemoRole = (e: Profile["experience"][number]) => demo.profile.experience.some((d) => d.company === e.company && d.title === e.title) && e.lines.every((l) => demoLines.has(l.text));
const isDemoSchool = (e: Profile["education"][number]) => demo.profile.education.some((d) => d.degree === e.degree && d.school === e.school);
const hasDemoProfile = (p: Profile | null) => Boolean(p && (p.experience.some(isDemoRole) || p.education.some(isDemoSchool)));

export async function hasSampleData(userId: Types.ObjectId) {
  return Boolean(await Job.exists(sampleJobs(userId))) || hasDemoProfile(await getProfile(userId));
}

/** Removes only what the demo added. Roles, skills and preferences the user entered stay. */
export async function clearSampleData(userId: Types.ObjectId) {
  const jobIds = await Job.find(sampleJobs(userId)).distinct("_id");
  const appIds = await Application.find({ userId, jobId: { $in: jobIds } }).distinct("_id");
  await LogEntry.deleteMany({ userId, appId: { $in: appIds } });
  await Application.deleteMany({ userId, _id: { $in: appIds } });
  await Job.deleteMany({ userId, _id: { $in: jobIds } });

  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const prefs = await Preferences.findOne({ userId });
  if (prefs) {
    if (same(prefs.roles, demo.preferences.roles)) prefs.roles = [];
    if (same(prefs.locations, demo.preferences.locations)) prefs.locations = [];
    if (prefs.salaryMin === demo.preferences.salaryMin) prefs.salaryMin = 0;
    await prefs.save();
  }

  const p = await getProfile(userId);
  if (p && hasDemoProfile(p)) {
    const d = demo.profile;
    const keep = (value: string, sample: string) => (value === sample ? "" : value);
    await updateProfile(userId, {
      ...p,
      headline: keep(p.headline, d.headline),
      phone: keep(p.phone, d.phone),
      location: keep(p.location, d.location),
      link: keep(p.link, d.link),
      // An untouched skills list is all sample; an edited one is the user's.
      skills: same(p.skills, d.skills) ? [] : p.skills,
      experience: p.experience.filter((e) => !isDemoRole(e)),
      education: p.education.filter((e) => !isDemoSchool(e)),
    });
  }
}
