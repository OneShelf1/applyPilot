import type { Types } from "mongoose";
import { decrypt, encrypt } from "../lib/crypto.js";
import { Profile as ProfileModel } from "../models/app-data.js";
import type { Profile } from "../shared/types.js";

export const emptyProfile = (name = "", email = ""): Profile => ({
  name, headline: "", email, phone: "", location: "", link: "", skills: [], experience: [], education: [],
});

export async function getProfile(userId: Types.ObjectId): Promise<Profile | null> {
  const doc = await ProfileModel.findOne({ userId });
  return doc ? (JSON.parse(decrypt(doc.enc)) as Profile) : null;
}

interface StoredFile { name?: string | null; size?: number | null; uploadedAt?: Date | null; status?: string | null; startedAt?: Date | null; error?: string | null }

/** What the browser sees about the stored PDF. A read that never finished (server restart) counts as failed. */
export function publicResumeFile(f: StoredFile | null | undefined) {
  if (!f?.name) return null;
  const stuck = f.status === "reading" && Date.now() - +(f.startedAt ?? 0) > 3 * 60_000;
  return {
    name: f.name, size: f.size, uploadedAt: f.uploadedAt,
    status: stuck ? "failed" : (f.status ?? undefined),
    error: stuck ? "Reading your resume was interrupted." : (f.error ?? undefined),
  };
}

/** Stores the profile only. Use updateProfile (profile-update.ts) for changes by the user. */
export async function saveProfile(userId: Types.ObjectId, profile: Profile, lineSeq?: number) {
  await ProfileModel.updateOne({ userId }, { $set: { enc: encrypt(JSON.stringify(profile)), ...(lineSeq ? { lineSeq } : {}) } }, { upsert: true });
  return profile;
}

/**
 * Turns an AI-read resume into a profile. Every bullet gets a reference (R1 is the contact line,
 * then R2, R3, ... in order), which is what cover-letter sentences cite. assignRefs then swaps in
 * permanent numbers when the user already had a resume.
 */
export function profileFromResume(r: {
  name: string; headline: string; email: string; phone: string; location: string; link: string; skills: string[];
  experience: { title: string; company: string; location: string; dates: string; lines: string[] }[];
  education: { degree: string; school: string; dates: string; note: string }[];
}): Profile {
  let n = 1;
  const cut = (s: string, max: number) => (s ?? "").trim().slice(0, max);
  return {
    name: cut(r.name, 100),
    headline: cut(r.headline, 160),
    email: cut(r.email, 254).toLowerCase(),
    phone: cut(r.phone, 40).replace(/[^0-9+()\-.\s]/g, ""),
    location: cut(r.location, 120),
    link: cut(r.link.replace(/^https?:\/\//, ""), 300),
    skills: [...new Set(r.skills.map((s) => cut(s, 60)).filter(Boolean))].slice(0, 60),
    experience: r.experience.slice(0, 30).map((e, i) => ({
      id: `e${i + 1}`,
      title: cut(e.title, 120),
      company: cut(e.company, 120),
      location: cut(e.location, 120),
      dates: cut(e.dates, 60),
      lines: e.lines.map((t) => cut(t, 500)).filter(Boolean).slice(0, 30).map((text) => ({ ref: `R${++n}`, text })),
    })),
    education: r.education.slice(0, 10).map((e) => ({ degree: cut(e.degree, 160), school: cut(e.school, 160), dates: cut(e.dates, 60), ref: `R${++n}`, ...(e.note.trim() ? { note: cut(e.note, 300) } : {}) })),
  };
}
