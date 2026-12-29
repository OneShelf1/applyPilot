import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { env } = await import("../src/config/env.js");
const { createApp } = await import("../src/app.js");
const { connectDb, disconnectDb } = await import("../src/db.js");
const { signAccessToken } = (await import("../src/lib/tokens.js")) as unknown as { signAccessToken: (u: unknown) => Promise<string> };
const { Application, Job, Preferences } = await import("../src/models/app-data.js");
const { User } = await import("../src/models/user.js");
const { fairShare, runDueSearches, searchJobsForUser } = await import("../src/services/job-search.js");
const { setupNewUser } = await import("../src/services/new-user.js");
const { foreignSalary, inIndia, rupeeRange } = await import("../src/shared/india.js");

const app = createApp();
let mongo: MongoMemoryServer | undefined;
beforeAll(async () => {
  const url = new URL(process.env.MONGODB_TEST_URI ?? (mongo = await MongoMemoryServer.create()).getUri());
  url.pathname = `/applypilot_test_${Date.now()}_${process.pid}`;
  await connectDb(url.toString());
});
afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await disconnectDb();
  await mongo?.stop();
});
beforeEach(() => void (env.SEED_DEMO_DATA = false));
afterEach(() => {
  env.JOOBLE_API_KEY = env.APIFY_TOKEN = env.ADZUNA_APP_ID = env.ADZUNA_APP_KEY = "";
  vi.restoreAllMocks();
});

let n = 0;
async function user(prefs: object = {}) {
  const u = await User.create({ name: "Asha Rao", email: `in${++n}@example.com`, emailVerified: true });
  await setupNewUser(u as never);
  await Preferences.updateOne({ userId: u._id }, { $set: { roles: ["Backend Engineer"], locations: ["Pune"], remote: false, ...prefs } });
  return { id: u._id, auth: { authorization: `Bearer ${await signAccessToken(u)}` } };
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const host = (u: unknown) => new URL(String(u)).host;

describe("India only", () => {
  it("tells Indian locations from foreign ones", () => {
    for (const ok of ["Bengaluru, Karnataka", "Pune", "Remote", "", "Hosur", "Chennai, TN", "Singapore / India", "Indore, Madhya Pradesh", "Punjab"]) expect([ok, inIndia(ok)]).toEqual([ok, true]);
    for (const no of ["New York, NY", "Remote (US)", "Austin, TX 78701", "Hyderabad, Pakistan", "London", "Dubai", "Indianapolis, IN", "San Francisco · Hybrid"]) expect([no, inIndia(no)]).toEqual([no, false]);
    expect(foreignSalary("$120k")).toBe(true);
    expect(foreignSalary("₹40,000 - ₹60,000")).toBe(false);
    expect(foreignSalary(undefined)).toBe(false);
    expect([rupeeRange(1000000, 3000000), rupeeRange(2500000, 2500000), rupeeRange(0, 800000)]).toEqual(["₹10L–₹30L", "₹25L", "Up to ₹8L"]);
  });

  it("hides saved jobs from abroad or retired sites, but keeps any the user applied to", async () => {
    const { id, auth } = await user();
    const add = (title: string, o: object) => Job.create({ userId: id, title, company: "X", applyVia: "form", ...o });
    await add("india", { source: "Adzuna", location: "Pune, Maharashtra", applyUrl: "https://www.adzuna.in/land/ad/1" });
    await add("us", { source: "Adzuna", location: "Kensington, Brooklyn", applyUrl: "https://www.adzuna.com/land/ad/2" });
    await add("old board", { source: "Greenhouse", location: "Bengaluru" });
    await add("mine", { source: "Manual", location: "London" });
    const applied = await add("applied", { source: "Lever", location: "Remote (US)" });
    await Application.create({ userId: id, jobId: applied._id, status: "drafted", method: "form", draftedAt: new Date(), greeting: "", signoff: "", paragraphs: [], answers: [] });
    const b = (await request(app).get("/api/bootstrap").set(auth).expect(200)).body;
    expect(b.jobs.map((j: { title: string }) => j.title).sort()).toEqual(["applied", "india", "mine"]);
    expect(await Job.countDocuments({ userId: id })).toBe(5); // nothing is deleted
  });
});

describe("Jooble", () => {
  const job = (o: object) => ({ id: 1, title: "Backend Engineer", company: "Acme", location: "Pune, Maharashtra", snippet: "...<b>Python</b> services", salary: "₹50,000", link: "https://in.jooble.org/desc/1", ...o });

  it("asks for each city, falls back to the shared address, and drops jobs outside India", async () => {
    env.JOOBLE_API_KEY = "test-key";
    const { id } = await user();
    const calls: [string, Record<string, unknown>][] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (u, init) => {
      calls.push([host(u), JSON.parse(String(init!.body))]);
      if (host(u) === "in.jooble.org") return reply({}, 403);
      return reply({ totalCount: 3, jobs: [job({}), job({ id: 2, company: "US Co", location: "Austin, TX", salary: "$90k" }), job({ id: 3, company: "", location: "Pune" })] });
    });
    const r = await searchJobsForUser(id);
    expect(calls.map((c) => c[0])).toEqual(["in.jooble.org", "jooble.org"]);
    expect(calls[1][1]).toMatchObject({ keywords: "Backend Engineer", location: "Pune" });
    expect(r).toMatchObject({ scanned: 3, added: 2, problems: [] });
    expect(await Job.findOne({ userId: id, externalId: "1" })).toMatchObject({ source: "Jooble", company: "Acme", salary: "₹50,000", about: "Python services", applyUrl: "https://in.jooble.org/desc/1" });
    expect((await Job.findOne({ userId: id, externalId: "3" }))!.company).toBe("Unknown company");
  });
});

describe("several sites together", () => {
  it("gives every site a share of the places", () => {
    const list = ["n1", "n2", "n3", "n4", "a1", "j1", "j2"];
    expect(fairShare(list, (s) => s[0], 5)).toEqual(["n1", "a1", "j1", "n2", "j2"]);
    expect(fairShare(list, (s) => s[0], 40).length).toBe(7);
  });

  it("treats Fullstack, Full-Stack and Full Stack as the same role", async () => {
    env.APIFY_TOKEN = "t";
    const { id } = await user({ roles: ["Full Stack Developer"] });
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => reply(["Java Fullstack Developer", "Full-Stack Developer", "Stack Developer"].map((title, i) => ({ id: `f${i}`, title, url: `https://www.naukri.com/${i}`, company: { name: `C${i}` }, locations: [{ label: "Pune" }] }))));
    expect((await searchJobsForUser(id)).added).toBe(2);
  });

  it("merges the same job, and one failing site doesn't stop the others or repeat its error", async () => {
    env.APIFY_TOKEN = "t";
    env.ADZUNA_APP_ID = env.ADZUNA_APP_KEY = "k";
    const { id } = await user({ locations: ["Pune", "Mumbai"] });
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (u) =>
      host(u) === "api.apify.com" ? reply({}, 402) : reply({ results: [{ id: "a1", title: "Backend Engineer", company: { display_name: "Acme" }, location: { display_name: "Pune, Maharashtra" }, redirect_url: "https://www.adzuna.in/1", description: "Node" }] }));
    const r = await searchJobsForUser(id);
    expect(r.added).toBe(1);
    expect(r.problems).toEqual(["Naukri: your Apify credit or memory limit is used up"]);

    // Naukri works again and lists the job Adzuna already found: it isn't added twice.
    spy.mockImplementation(async (u) => (host(u) === "api.apify.com" ? reply([{ id: "n1", title: "Backend Engineer", url: "https://www.naukri.com/1", company: { name: "Acme" }, locations: [{ label: "Pune" }] }]) : reply({ results: [] })));
    expect((await searchJobsForUser(id)).added).toBe(0);
  });

  it("runs once when asked twice at the same time, and only for sites with a key", async () => {
    const { id } = await user();
    expect((await searchJobsForUser(id)).problems[0]).toMatch(/No job site is ready/);
    expect(await runDueSearches()).toBe(0);
    env.APIFY_TOKEN = "t";
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => reply([]));
    await Promise.all([searchJobsForUser(id), searchJobsForUser(id)]);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
