/** Saving a profile changes what letters may claim and how jobs score, so everything is refreshed together. */
import type { Types } from "mongoose";
import { Application, Profile as ProfileModel } from "../models/app-data.js";
import { assignRefs } from "../shared/resume.js";
import type { Profile } from "../shared/types.js";
import { syncDrafts } from "./draft-check.js";
import { rescoreJobs, visibleJobs } from "./job-search.js";
import { getProfile, saveProfile } from "./profile.js";

export async function updateProfile(userId: Types.ObjectId, next: Profile, opts: { fromUpload?: boolean } = {}) {
  const [before, doc] = await Promise.all([getProfile(userId), ProfileModel.findOne({ userId }).select("lineSeq")]);
  const { profile, lineSeq } = assignRefs(next, before, doc?.lineSeq ?? 1, opts.fromUpload);
  await saveProfile(userId, profile, lineSeq);
  const flaggedDrafts = await syncDrafts(userId, profile);
  await rescoreJobs(userId, profile);
  const [jobs, apps] = await Promise.all([visibleJobs(userId), Application.find({ userId }).sort({ draftedAt: -1 })]);
  return { profile, jobs, apps, flaggedDrafts };
}
