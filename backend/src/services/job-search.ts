/**
 * Daily job search. Reads the job sites in job-sources.ts, keeps postings in India that fit the user's
 * roles, places and salary floor, scores them against the user's skills, and saves the new ones.
 *
 * Postings that ask for applications by email keep that address, so an approved letter can be sent
 * from the user's own mailbox. Every other job is a form the user submits themselves.
 * Nothing is ever applied to here: new jobs only show up in the Jobs list.
 */
import { createHash } from "node:crypto";
import { Types } from "mongoose";
import { Application, Job, Preferences } from "../models/app-data.js";
import { foreignSalary, inIndia } from "../shared/india.js";
import { norm, scorePosting } from "../shared/skills.js";
import type { Profile } from "../shared/types.js";
import { firstParagraph, readSource, SOURCE_NAMES, SOURCES, type Posting, type Query } from "./job-sources.js";
import { isDemoAddress } from "./mailbox.js";
import { getProfile } from "./profile.js";

const MAX_TEXT = 8000;

/**
 * The jobs to show. Jobs saved by earlier versions from Greenhouse, Lever or another country stay in the
 * database, but are only listed when the user has an application for them, so no history is lost.
 */
export async function visibleJobs(userId: Types.ObjectId) {
  const [jobs, applied] = await Promise.all([Job.find({ userId }).sort({ score: -1 }), Application.distinct("jobId", { userId })]);
  const keep = new Set(applied.map(String));
  return jobs.filter((j) => {
    if (j.source === "Manual" || keep.has(String(j._id))) return true;
    if (!(SOURCE_NAMES as string[]).includes(j.source)) return false;
    if (j.sample) return true;
    return inIndia(j.location ?? "") && !foreignSalary(j.salary ?? "") && !/\/\/(?:www\.)?adzuna\.(?!in\/)/i.test(j.applyUrl ?? "");
  });
}

/* ---------- Matching ---------- */
const SENIORITY = new Set(["senior", "sr", "junior", "jr", "lead", "staff", "principal", "intern", "i", "ii", "iii"]);
const roleWords = (role: string) => norm(role).trim().split(/\s+/).filter((w) => w.length > 1 && !SENIORITY.has(w));

function titleMatches(title: string, roles: string[]) {
  const t = norm(title);
  // Internships only when the user asked for them.
  if (/ (intern|internship|co op) /.test(t) && !roles.some((r) => / (intern|internship|co op) /.test(norm(r)))) return undefined;
  return roles.find((r) => {
    const words = roleWords(r);
    return words.length > 0 && words.every((w) => t.includes(` ${w} `));
  });
}

// Cities that job boards list under either name.
const CITY_NAMES = [["bangalore", "bengaluru"], ["gurgaon", "gurugram"], ["mumbai", "bombay"], ["chennai", "madras"], ["kolkata", "calcutta"], ["new york", "nyc"], ["delhi", "new delhi"]];
const cityOf = (location: string) => location.split(",")[0].trim().toLowerCase();
const isRemoteWord = (location: string) => /^(remote|anywhere|work from home|wfh)\b/i.test(location.trim());

function placeMatches(p: Posting, locations: string[], remoteOk: boolean) {
  if (!locations.length || p.inPlace) return true;
  if (p.remote && (remoteOk || locations.some(isRemoteWord))) return true;
  const loc = p.location.toLowerCase();
  return locations.some((l) => {
    const city = cityOf(l);
    if (city.length < 2) return false;
    return (CITY_NAMES.find((names) => names.includes(city)) ?? [city]).some((name) => loc.includes(name));
  });
}

/** The same job is often listed once per city and on several sites. Keeps one per title and company. */
export function mergeDuplicates(postings: Posting[]) {
  const groups = new Map<string, Posting[]>();
  for (const p of postings) {
    const k = postingKey(p);
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  return [...groups.values()].map((same) => {
    const best = [...same].sort((a, b) => SOURCE_NAMES.indexOf(a.source) - SOURCE_NAMES.indexOf(b.source))[0];
    const places = [...new Set(same.filter((p) => p.source === best.source).map((p) => p.location).filter(Boolean))];
    const more = places.length - 3;
    return { ...best, location: places.slice(0, 3).join(" / ") + (more > 0 ? ` +${more} more` : "") };
  });
}
const UNKNOWN_COMPANY = "Unknown company";
const jobKey = (title: string, company: string) => `${norm(title).trim()}|${norm(company).trim()}`;
/** Without a company, two jobs with the same title can't be told apart, so each stays separate. */
const postingKey = (p: Posting) => (p.company ? jobKey(p.title, p.company) : `${p.source}:${p.externalId}`);

/**
 * An address the posting itself asks applicants to write to. Deliberately strict: an address for
 * accommodation requests, privacy or support must never receive someone's resume.
 */
export function applyEmail(text: string) {
  for (const m of text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi)) {
    const address = m[0].toLowerCase();
    const before = text.slice(Math.max(0, m.index - 140), m.index);
    const around = text.slice(Math.max(0, m.index - 250), m.index + m[0].length + 150);
    if (/^(no-?reply|do-?not-?reply|privacy|legal|accommodat|accessib|security|support|help|gdpr|dpo|press|media|abuse|fraud)/.test(address)) continue;
    if (/accommodat|disabilit|privacy|data protection|gdpr|fraud|scam|phishing|impersonat|legitimate|unsolicited|agenc(?:y|ies)|unsubscribe/i.test(around)) continue;
    if (!/\b(?:send|submit|e-?mail|mail|share|forward|apply|write)\b/i.test(before) || !/\b(?:resumes?|résumés?|cvs?|cover letter|application|apply)\b/i.test(around)) continue;
    if (isDemoAddress(address)) continue;
    return address;
  }
  return undefined;
}

/* ---------- Scoring ---------- */
const fitsLabel = (source: string, role: string | undefined) => (source === "Manual" ? "Added by you" : role ? `Title fits your “${role}” search` : "Found by an earlier search");

/** Scores every saved job again, after the user's skills or roles changed. */
export async function rescoreJobs(userId: Types.ObjectId, profile: Profile | null) {
  const [jobs, prefs] = await Promise.all([Job.find({ userId }).select("+postingText"), Preferences.findOne({ userId })]);
  const roles = prefs?.roles.length ? prefs.roles : profile?.headline ? [profile.headline] : [];
  const updates = jobs.map((j) => {
    const requirements = (j.requirements ?? []).map((r) => r.text ?? "").filter(Boolean);
    // Jobs saved before the full text was kept: the skills found in it back then are part of what it said.
    const text = j.postingText ?? [j.about ?? "", ...requirements, ...j.matched, ...j.gaps].join("\n");
    const s = scorePosting({ title: j.title, company: j.company, text, requirements }, fitsLabel(j.source, titleMatches(j.title, roles)), profile?.skills ?? []);
    const { score, ...rest } = s;
    return { updateOne: { filter: { _id: j._id, userId }, update: score === undefined ? { $set: rest, $unset: { score: 1 as const } } : { $set: { ...rest, score } } } };
  });
  if (updates.length) await Job.bulkWrite(updates);
}

/* ---------- A job the user adds by hand ---------- */
export interface ManualJobInput {
  title: string;
  company: string;
  location: string;
  url?: string;
  recipient?: string;
  description: string;
}

export async function addManualJob(userId: Types.ObjectId, input: ManualJobInput) {
  const profile = await getProfile(userId);
  const text = input.description.replace(/\r/g, "");
  const requirements = text.split("\n").filter((l) => /^\s*[-*•·▪]\s*\S/.test(l)).map((l) => l.replace(/^\s*[-*•·▪]\s*/, "").trim()).filter((l) => l.length > 8 && l.length < 300).slice(0, 8);
  const s = scorePosting({ title: input.title, company: input.company, text, requirements }, fitsLabel("Manual", undefined), profile?.skills ?? []);
  return Job.create({
    userId, source: "Manual", externalId: createHash("sha256").update(jobKey(input.title, input.company) + `|${norm(input.location)}`).digest("hex").slice(0, 32),
    title: input.title, company: input.company, location: input.location, foundAt: new Date(), ...s,
    applyVia: input.recipient ? "email" : "form", applyUrl: input.url, recipient: input.recipient, about: text.trim() ? firstParagraph(text.trim()) : undefined, postingText: text.slice(0, MAX_TEXT),
  });
}

/** Takes the best of each group in turn, so one site with many results can't push the others out. */
export function fairShare<T>(sorted: T[], groupOf: (t: T) => string, max: number) {
  const groups = new Map<string, T[]>();
  for (const t of sorted) groups.set(groupOf(t), [...(groups.get(groupOf(t)) ?? []), t]);
  const picked: T[] = [];
  for (let i = 0; picked.length < Math.min(max, sorted.length); i++) for (const g of groups.values()) if (i < g.length && picked.length < max) picked.push(g[i]);
  return picked;
}

/* ---------- Run a search for one user ---------- */
const NO_ROLES = "Add at least one target role in Preferences.";
const NO_SOURCES = "No job site is ready. Turn one on in Preferences, and add its key to the backend's .env.";

export interface SearchResult {
  added: number;
  scanned: number;
  matched: number;
  problems: string[];
}

const running = new Map<string, Promise<SearchResult>>();
/** One search at a time per user: asking again while one runs waits for that one, so nothing is paid for twice. */
export function searchJobsForUser(userId: Types.ObjectId): Promise<SearchResult> {
  const key = String(userId);
  const current = running.get(key) ?? runSearch(userId).finally(() => running.delete(key));
  running.set(key, current);
  return current;
}

async function runSearch(userId: Types.ObjectId): Promise<SearchResult> {
  const [prefs, profile] = await Promise.all([Preferences.findOne({ userId }), getProfile(userId)]);
  const result: SearchResult = { added: 0, scanned: 0, matched: 0, problems: [] };
  if (!prefs) return result;
  const roles = prefs.roles.length ? prefs.roles : profile?.headline ? [profile.headline] : [];
  if (!roles.length) {
    result.problems.push(NO_ROLES);
    return result;
  }

  const names = SOURCE_NAMES.filter((n) => prefs.sources?.[n] && SOURCES[n].enabled());
  if (!names.length) {
    result.problems.push(NO_SOURCES);
    return result;
  }

  // Each chosen city (up to 3), plus remote jobs across India when the user wants them.
  const cities = prefs.locations.filter((l) => !isRemoteWord(l)).map((l) => (cityOf(l) === "india" ? "" : l.split(",")[0].trim()));
  const places = [...new Set(cities)].slice(0, 3);
  if (!prefs.locations.length) places.push("");
  const wantsRemote = (prefs.remote || prefs.locations.some(isRemoteWord)) && !places.includes("");
  const queries: Query[] = roles.slice(0, 3).flatMap((role) => [
    ...places.map((place) => ({ role, place, remote: false, inPlace: true })),
    ...(wantsRemote ? [{ role, place: "", remote: true, inPlace: false }] : []),
  ]);
  const read = await Promise.all(names.map((n) => readSource(n, queries)));
  const postings = read.flatMap((r) => r.postings);
  result.problems.push(...read.flatMap((r) => r.problems));
  result.scanned = postings.length;

  const skills = profile?.skills ?? [];
  // The same job can come back under a new id, or from another site.
  const saved = await visibleJobs(userId);
  const savedKeys = new Map(saved.map((j) => [jobKey(j.title, j.company), j]));
  const seen = (p: Posting) => {
    const j = p.company ? savedKeys.get(jobKey(p.title, p.company)) : undefined;
    return Boolean(j && !(j.source === p.source && j.externalId === p.externalId));
  };
  const byId = new Map(postings.map((p) => [`${p.source}:${p.externalId}`, p]));
  const matching = [...byId.values()]
    .map((p) => ({ p, role: titleMatches(p.title, roles) }))
    .filter((x): x is { p: Posting; role: string } => Boolean(x.role))
    .filter(({ p }) => inIndia(p.location) && !foreignSalary(p.salary))
    .filter(({ p }) => placeMatches(p, prefs.locations, prefs.remote))
    .filter(({ p }) => !(prefs.salaryMin && p.salaryMax && p.salaryMax < prefs.salaryMin))
    .map(({ p }) => p);
  const scored = mergeDuplicates(matching)
    .filter((p) => !seen(p))
    .map((p) => ({ p, ...scorePosting(p, fitsLabel(p.source, titleMatches(p.title, roles)), skills) }))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  const fits = fairShare(scored, (f) => f.p.source, 40);
  result.matched = fits.length;

  for (const f of fits) {
    const recipient = applyEmail(f.p.text);
    const r = await Job.updateOne(
      { userId, source: f.p.source, externalId: f.p.externalId },
      {
        $setOnInsert: {
          userId, source: f.p.source, externalId: f.p.externalId, title: f.p.title, company: f.p.company || UNKNOWN_COMPANY, location: f.p.location || (f.p.remote ? "Remote" : ""),
          salary: f.p.salary, foundAt: new Date(), score: f.score, matched: f.matched, gaps: f.gaps, reason: f.reason, applyVia: recipient ? "email" : "form",
          recipient, applyUrl: f.p.url, about: f.p.about, requirements: f.requirements,
        },
        $set: { postingText: f.p.text.slice(0, MAX_TEXT) },
      },
      { upsert: true },
    );
    result.added += r.upsertedCount;
  }

  await rescoreJobs(userId, profile);
  await Preferences.updateOne({ userId }, { $set: { lastSearchAt: new Date() } });
  return result;
}

/* ---------- Daily schedule ---------- */
function todaysSearchTime(label: string) {
  const m = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(label);
  if (!m) return null;
  const d = new Date();
  d.setHours((Number(m[1]) % 12) + (m[3] === "PM" ? 12 : 0), Number(m[2]), 0, 0);
  return d;
}

/**
 * Users whose search time has passed today and who haven't been searched since.
 * ignoreTime: for a once-a-day scheduler. Searches everyone not searched in the last 12 hours.
 */
export async function runDueSearches({ ignoreTime = false } = {}) {
  const now = new Date();
  const ready = SOURCE_NAMES.filter((n) => SOURCES[n].enabled());
  if (!ready.length) return 0;
  const candidates = await Preferences.find({ $or: ready.map((n) => ({ [`sources.${n}`]: { $ne: false } })) }).select("userId searchTime lastSearchAt");
  let total = 0;
  for (const p of candidates) {
    const due = ignoreTime ? new Date(now.getTime() - 12 * 3_600_000) : todaysSearchTime(p.searchTime);
    if (!due || now < due || (p.lastSearchAt && p.lastSearchAt >= due)) continue;
    try {
      const r = await searchJobsForUser(p.userId);
      total += r.added;
      // Nothing to search for yet (no roles or sites): this comes round every minute, so stay quiet.
      if (r.scanned || r.added || ![NO_ROLES, NO_SOURCES].includes(r.problems[0])) console.log(`[search] user ${p.userId}: ${r.added} new of ${r.matched} matching (${r.scanned} scanned)${r.problems.length ? ` · ${r.problems.join("; ")}` : ""}`);
    } catch (e) {
      console.error(`[search] user ${p.userId}:`, (e as Error).message);
    }
  }
  return total;
}

/** Checks every minute for users whose daily search time has come. Returns a stop function. */
export function startSearchSchedule(everyMs = 60_000) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runDueSearches();
    } catch (e) {
      console.error("[search]", (e as Error).message);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, everyMs);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
