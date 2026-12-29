/**
 * The job sites ApplyPilot reads. Every one is asked for jobs in India only.
 *
 *   Naukri: Naukri.com, read by the Apify actor valig/naukri-jobs-scraper   (APIFY_TOKEN; Apify charges per job)
 *   Adzuna: api.adzuna.com/v1/api/jobs/in/search                            (ADZUNA_APP_ID + ADZUNA_APP_KEY, free)
 *   Jooble: in.jooble.org/api/{key}, needs a key made on in.jooble.org      (JOOBLE_API_KEY, free, 100 requests a day)
 *
 * Reading is polite: one request per second per site, and an honest User-Agent.
 */
import { adzunaEnabled, env, joobleEnabled, naukriEnabled } from "../config/env.js";
import { rupeeRange } from "../shared/india.js";
import type { Source } from "../shared/types.js";

export interface Posting {
  source: Source;
  externalId: string;
  title: string;
  company: string; // "" when the site doesn't say
  location: string;
  remote: boolean;
  salary?: string;
  /** Rupees per year. */
  salaryMax?: number;
  /** The site already searched one of the user's places, so its wording of the location doesn't matter. */
  inPlace?: boolean;
  url: string;
  about: string;
  requirements: string[];
  text: string; // plain text used for matching
}

/** One search: a role in a city, across India (place ""), or remote. */
export interface Query {
  role: string;
  place: string;
  remote: boolean;
  /** False for the remote search, whose results still have to pass the user's place filter. */
  inPlace: boolean;
}

/* ---------- Requests ---------- */
const UA = "ApplyPilot-JobSearch/1.0 (+personal job search; 1 req/s)";
const nextSlot = new Map<string, number>();

class HttpStatus extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

async function getJson<T>(url: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<T> {
  const { host } = new URL(url);
  const at = Math.max(Date.now(), nextSlot.get(host) ?? 0);
  nextSlot.set(host, at + 1000);
  if (at > Date.now()) await new Promise((r) => setTimeout(r, at - Date.now()));
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { "user-agent": UA, accept: "application/json", ...init.headers }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new Error((e as Error).name === "TimeoutError" ? "took too long to answer" : "couldn't be reached", { cause: e });
  }
  if (!res.ok) throw new HttpStatus(res.status);
  return (await res.json()) as T;
}
const postJson = (body: object, headers: Record<string, string> = {}): RequestInit => ({ method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

/* ---------- HTML → text ---------- */
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };
const decode = (s: string) => s.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => {
  if (e[0] === "#") {
    const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  }
  return ENT[e.toLowerCase()] ?? m;
});
const stripTags = (html: string) => decode(html.replace(/<br\s*\/?>|<\/(p|li|div|h\d)>/gi, "\n").replace(/<[^>]+>/g, " ")).replace(/[ \t\u00a0]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
const listItems = (html: string) => [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => stripTags(m[1])).filter((t) => t.length > 8 && t.length < 300);
/** "Rubrik Job Board" → "Rubrik": the board's name, not the employer's. */
export const companyName = (name: string) => name.replace(/[\s\-–|:]*\b(?:job board|jobs board|careers?(?: page| site)?|jobs)\s*$/i, "").trim() || name;
export const firstParagraph = (text: string) => (text.split("\n").find((l) => l.length > 80) ?? text).slice(0, 600);
const isRemote = (s: string) => /\b(?:remote|work from home|wfh)\b/i.test(s);

/* ---------- Adzuna ---------- */
async function fromAdzuna({ role, place, remote, inPlace }: Query): Promise<Posting[]> {
  const q = new URLSearchParams({ app_id: env.ADZUNA_APP_ID!, app_key: env.ADZUNA_APP_KEY!, what: remote ? `${role} remote` : role, results_per_page: "30", "content-type": "application/json" });
  if (place) q.set("where", place);
  const data = await getJson<{
    results?: { id: string; title: string; company?: { display_name?: string }; location?: { display_name?: string }; redirect_url: string; description?: string; salary_min?: number; salary_max?: number }[];
  }>(`https://api.adzuna.com/v1/api/jobs/in/search/1?${q}`);
  return (data.results ?? []).map((r) => {
    const text = stripTags(r.description ?? "");
    const location = r.location?.display_name ?? "";
    return {
      source: "Adzuna" as const,
      externalId: String(r.id),
      title: stripTags(r.title),
      company: companyName(r.company?.display_name ?? ""),
      location,
      remote: isRemote(`${location} ${text}`),
      salary: r.salary_min && r.salary_max ? rupeeRange(r.salary_min, r.salary_max) : undefined,
      salaryMax: r.salary_max,
      inPlace,
      url: r.redirect_url,
      about: text.slice(0, 600),
      requirements: [],
      text,
    };
  });
}

/* ---------- Jooble ---------- */
interface JoobleResult {
  jobs?: { id: number | string; title?: string; location?: string; snippet?: string; salary?: string; link?: string; company?: string }[];
}
// Keys belong to one country's site. Jooble's docs show the shared address, so that is tried when the Indian one refuses.
const JOOBLE_HOSTS = ["in.jooble.org", "jooble.org"];
let joobleHost: string | undefined;

async function askJooble(init: RequestInit): Promise<JoobleResult> {
  const ask = (host: string) => getJson<JoobleResult>(`https://${host}/api/${encodeURIComponent(env.JOOBLE_API_KEY!)}`, init);
  if (joobleHost) return ask(joobleHost);
  for (const host of JOOBLE_HOSTS) {
    try {
      const data = await ask(host);
      joobleHost = host;
      return data;
    } catch (e) {
      if (host === JOOBLE_HOSTS.at(-1) || !(e instanceof HttpStatus && [403, 404].includes(e.status))) throw e;
    }
  }
  throw new HttpStatus(403);
}

async function fromJooble({ role, place, remote, inPlace }: Query): Promise<Posting[]> {
  const init = postJson({ keywords: remote ? `${role} remote` : role, location: place || "India", page: 1, ResultOnPage: 30 });
  const data = await askJooble(init);
  return (data.jobs ?? []).filter((j) => j.id && j.title && j.link).map((j) => {
    const text = stripTags(j.snippet ?? "").replace(/^[.…\s]+/, "");
    const location = j.location ?? "";
    return {
      source: "Jooble" as const,
      externalId: String(j.id),
      title: stripTags(j.title!),
      company: companyName(j.company?.trim() ?? ""),
      location,
      remote: isRemote(`${location} ${text}`),
      salary: j.salary?.trim() || undefined, // free text, sometimes monthly: shown, but not compared with the salary floor
      inPlace,
      url: j.link!,
      about: text.slice(0, 600),
      requirements: [],
      text,
    };
  });
}

/* ---------- Naukri, through Apify ---------- */
const NAUKRI_ACTOR = "valig~naukri-jobs-scraper";
/** Jobs per search. Apify charges for each one, so a whole daily search stays around ten US cents at most. */
const NAUKRI_LIMIT = 20;

interface NaukriJob {
  id?: string | number;
  title?: string;
  url?: string;
  company?: { name?: string };
  salary?: { currency?: string; minimum?: number; maximum?: number };
  experience?: { text?: string };
  description?: { full?: string; short?: string };
  skills?: { preferred?: string[]; other?: string[] };
  locations?: { label?: string }[];
  wfhType?: string;
}

async function fromNaukri({ role, place, remote, inPlace }: Query): Promise<Posting[]> {
  const input = { keywords: role, ...(place ? { location: place } : {}), ...(remote ? { wfhType: ["2"] } : {}), sort: "r", jobAge: "15", limit: NAUKRI_LIMIT };
  const data = await getJson<NaukriJob[]>(
    `https://api.apify.com/v2/acts/${NAUKRI_ACTOR}/run-sync-get-dataset-items?timeout=90&maxTotalChargeUsd=0.1`,
    postJson(input, { authorization: `Bearer ${env.APIFY_TOKEN}` }), // in a header, so it never shows up in a logged URL
    120_000,
  );
  return (Array.isArray(data) ? data : []).filter((j) => j.id && j.title && j.url).slice(0, NAUKRI_LIMIT).map((j) => {
    const html = j.description?.full || j.description?.short || "";
    const skills = [...(j.skills?.preferred ?? []), ...(j.skills?.other ?? [])];
    const body = stripTags(html);
    const location = (j.locations ?? []).map((l) => l.label).filter(Boolean).join(" / ");
    const { minimum = 0, maximum = 0, currency = "INR" } = j.salary ?? {};
    const paid = maximum > 0;
    return {
      source: "Naukri" as const,
      externalId: String(j.id),
      title: stripTags(j.title!),
      company: companyName(j.company?.name ?? ""),
      location,
      remote: j.wfhType === "2" || isRemote(location),
      salary: paid ? (currency === "INR" ? rupeeRange(minimum, maximum) : `${currency} ${maximum}`) : undefined,
      salaryMax: paid && currency === "INR" ? maximum : undefined,
      inPlace,
      url: j.url!,
      about: body.replace(/\s+/g, " ").slice(0, 600),
      requirements: [...(j.experience?.text ? [`Experience: ${j.experience.text}`] : []), ...listItems(html)].slice(0, 8),
      text: [body, skills.length ? `Skills: ${skills.join(", ")}` : ""].filter(Boolean).join("\n"),
    };
  });
}

/* ---------- All of them ---------- */
interface SourceInfo {
  read: (q: Query) => Promise<Posting[]>;
  enabled: () => boolean;
  /** Searches running at once. Each Apify run uses memory, which its free plan limits. */
  parallel: number;
  errors: Record<number, string>;
}
const refused = (key: string) => `the key was refused. Check ${key} in the backend's .env`;
/** Best detail first: when a job is on several sites, the first one listed here is kept. */
export const SOURCES: Record<Source, SourceInfo> = {
  Naukri: {
    read: fromNaukri, enabled: naukriEnabled, parallel: 2,
    errors: { 400: "Apify didn't accept the search", 401: refused("APIFY_TOKEN"), 402: "your Apify credit or memory limit is used up", 403: refused("APIFY_TOKEN"), 408: "took too long to answer", 429: "Apify is busy, try again in a minute" },
  },
  Adzuna: { read: fromAdzuna, enabled: adzunaEnabled, parallel: 1, errors: { 401: refused("ADZUNA_APP_ID and ADZUNA_APP_KEY"), 403: refused("ADZUNA_APP_ID and ADZUNA_APP_KEY"), 429: "today's request limit is used up" } },
  Jooble: {
    read: fromJooble, enabled: joobleEnabled, parallel: 1,
    errors: { 403: "the key was refused. JOOBLE_API_KEY must be a key made on in.jooble.org", 404: "the key was refused. JOOBLE_API_KEY must be a key made on in.jooble.org", 429: "today's 100 free requests are used up" },
  },
};
export const SOURCE_NAMES = Object.keys(SOURCES) as Source[];

/** Runs every query on one site. A site that fails is reported once and never stops the others. */
export async function readSource(name: Source, queries: Query[]) {
  const { read, parallel, errors } = SOURCES[name];
  const postings: Posting[] = [];
  const problems = new Set<string>();
  const queue = [...queries];
  let stop = false;
  const worker = async () => {
    for (let q = queue.shift(); q && !stop; q = queue.shift()) {
      try {
        postings.push(...(await read(q)));
      } catch (e) {
        const status = e instanceof HttpStatus ? e.status : 0;
        problems.add(`${name}: ${errors[status] ?? (e as Error).message}`);
        // A refused key or a used-up limit fails the same way every time: don't keep asking.
        if (errors[status] && status !== 408 && status !== 400) stop = true;
      }
    }
  };
  await Promise.all(Array.from({ length: parallel }, worker));
  return { postings, problems: [...problems] };
}
