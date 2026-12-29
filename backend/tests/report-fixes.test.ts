// Regression tests for the job seeker test report of 26 December 2026. Numbers are the report's issue numbers.
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ai = vi.hoisted(() => ({ ready: false, trace: vi.fn(), parse: vi.fn(), write: vi.fn(), check: vi.fn() }));
vi.mock("../src/lib/ai.js", () => ({ aiReady: () => ai.ready, traceSentences: ai.trace, parseResumePdf: ai.parse, writeLetter: ai.write, factCheck: ai.check }));

const { createApp } = await import("../src/app.js");
const { env } = await import("../src/config/env.js");
const { connectDb, disconnectDb } = await import("../src/db.js");
const { HttpError } = await import("../src/lib/errors.js");
const { signAccessToken } = (await import("../src/lib/tokens.js")) as unknown as { signAccessToken: (u: unknown) => Promise<string> };
const { Application, Job, LogEntry, Preferences } = await import("../src/models/app-data.js");
const { User } = await import("../src/models/user.js");
const { applyEmail, mergeDuplicates, searchJobsForUser } = await import("../src/services/job-search.js");
const { companyName } = await import("../src/services/job-sources.js");
const { dispatchQueued } = await import("../src/services/dispatch.js");
const { setupNewUser } = await import("../src/services/new-user.js");
const { asSentence } = await import("../src/services/drafting.js");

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
beforeEach(() => {
  env.SEED_DEMO_DATA = false;
  ai.ready = false;
  for (const f of [ai.trace, ai.parse, ai.write, ai.check]) f.mockReset();
});
afterEach(() => vi.restoreAllMocks());

let n = 0;
const profile = {
  name: "Asha Rao", headline: "", email: "", phone: "", location: "", link: "", skills: ["React.js", "NodeJS", "Postgres"],
  experience: [
    { id: "e1", title: "Developer", company: "Zenlabs", location: "", dates: "2022 – now", lines: [{ ref: "R2", text: "Built REST APIs in Node.js for 500 users." }, { ref: "R3", text: "iPhone Production Yield Monitoring" }] },
    { id: "e2", title: "Intern", company: "Orbit", location: "", dates: "2021", lines: [{ ref: "R4", text: "Rebuilt the dashboard in React." }] },
  ],
  education: [],
};
async function user(withProfile = true) {
  const u = await User.create({ name: "Asha Rao", email: `u${++n}@example.com`, emailVerified: true });
  await setupNewUser(u as never);
  const auth = { authorization: `Bearer ${await signAccessToken(u)}` };
  if (withProfile) await request(app).put("/api/profile").set(auth).send(profile).expect(200);
  return { u, id: u._id, auth };
}
const yes = { userConfirmed: true, attested: true };
type S = { id: string; text: string; cite: { kind: string; ref?: string; note?: string } };
const sentences = (a: { paragraphs: { sentences: S[] }[] }) => a.paragraphs.flatMap((p) => p.sentences);

async function draft(id: mongoose.Types.ObjectId, auth: Record<string, string>, job: object = {}) {
  const j = await Job.create({ userId: id, title: "React Developer", company: "Acme", source: "Manual", applyVia: "email", recipient: "hr@acme.example", about: "React dashboard work with Node.js", ...job });
  return (await request(app).post(`/api/jobs/${j._id}/draft`).set(auth).expect(201)).body.app;
}

describe("1, 12: edited sentences are fact-checked again", () => {
  it("flags a false edit, blocks approval, and clears the flag once it's corrected", async () => {
    const { id, auth } = await user();
    const d = await draft(id, auth);
    const s = sentences(d)[1];
    ai.ready = true;
    ai.trace.mockResolvedValueOnce(new Map([[s.id, { source: "", note: "No PhD on the resume." }]]));
    let r = await request(app).patch(`/api/applications/${d.id}/sentences/${s.id}`).set(auth).send({ text: "I have a PhD from MIT." }).expect(200);
    expect(sentences(r.body.app)[1].cite).toMatchObject({ kind: "none", note: "No PhD on the resume." });
    await request(app).post(`/api/applications/${d.id}/approve`).set(auth).send({ ...yes, acceptUnchecked: true }).expect(422);

    ai.trace.mockResolvedValueOnce(new Map([[s.id, { source: "r2", note: "" }]]));
    r = await request(app).patch(`/api/applications/${d.id}/sentences/${s.id}`).set(auth).send({ text: "I built APIs in Node.js." }).expect(200);
    expect(sentences(r.body.app)[1].cite).toMatchObject({ kind: "resume", ref: "R2" });
    await request(app).post(`/api/applications/${d.id}/approve`).set(auth).send(yes).expect(200);
  });

  it("never accepts a source the model made up", async () => {
    const { id, auth } = await user();
    const d = await draft(id, auth);
    const s = sentences(d)[1];
    ai.ready = true;
    ai.trace.mockResolvedValueOnce(new Map([[s.id, { source: "R99", note: "" }]]));
    const r = await request(app).patch(`/api/applications/${d.id}/sentences/${s.id}`).set(auth).send({ text: "12 years at Google." }).expect(200);
    expect(sentences(r.body.app)[1].cite.kind).toBe("none");
  });

  it("without AI, marks it unchecked: approval needs the user to vouch for it, and the log says so", async () => {
    const { id, auth } = await user();
    const d = await draft(id, auth);
    const s = sentences(d)[1];
    const r = await request(app).patch(`/api/applications/${d.id}/sentences/${s.id}`).set(auth).send({ text: "I spent 12 years at Google." }).expect(200);
    expect(sentences(r.body.app)[1].cite.kind).toBe("unchecked");
    expect(r.body.notice).toMatch(/can't be fact-checked/);
    const no = await request(app).post(`/api/applications/${d.id}/approve`).set(auth).send(yes).expect(422);
    expect(no.body.error.message).toMatch(/fact-checked/);
    await request(app).post(`/api/applications/${d.id}/recheck`).set(auth).expect(503);
    const ok = await request(app).post(`/api/applications/${d.id}/approve`).set(auth).send({ ...yes, acceptUnchecked: true }).expect(200);
    expect(ok.body.log.approval).toMatch(/edited by you, not fact-checked/);
  });

  it("a slow check can't put a citation on newer text", async () => {
    const { id, auth } = await user();
    const d = await draft(id, auth);
    const s = sentences(d)[1];
    ai.ready = true;
    ai.trace.mockImplementationOnce(async () => {
      await Application.updateOne({ _id: d.id }, { $set: { "paragraphs.1.sentences.0.text": "Newer text." } });
      return new Map([[s.id, { source: "R2", note: "" }]]);
    });
    const r = await request(app).patch(`/api/applications/${d.id}/sentences/${s.id}`).set(auth).send({ text: "I built APIs." }).expect(200);
    expect(sentences(r.body.app)[1]).toMatchObject({ text: "Newer text.", cite: { kind: "unchecked" } });
  });

  it("rewrites a draft, but keeps the old letter when the AI fails", async () => {
    const { id, auth } = await user();
    const d = await draft(id, auth);
    await request(app).delete(`/api/applications/${d.id}/sentences/s2`).set(auth).expect(200);
    const r = await request(app).post(`/api/applications/${d.id}/rewrite`).set(auth).expect(200);
    expect(sentences(r.body.app).length).toBe(sentences(d).length);
    ai.ready = true;
    ai.write.mockRejectedValueOnce(new HttpError(503, "ai_busy", "busy"));
    await request(app).post(`/api/applications/${d.id}/rewrite`).set(auth).expect(503);
    expect((await Application.findById(d.id))!.writer).toBe("resume");
  });
});

describe("2, 3: new users start empty", () => {
  it("has no fake resume, jobs or history when sample data is off", async () => {
    const { auth } = await user(false);
    const b = (await request(app).get("/api/bootstrap").set(auth).expect(200)).body;
    expect(b.profile.experience).toEqual([]);
    expect([b.jobs, b.apps, b.log, b.sentToday, b.sampleData]).toEqual([[], [], [], 0, false]);
  });

  it("sample data never contains approvals or sends, and clears without touching the user's own data", async () => {
    env.SEED_DEMO_DATA = true;
    const { u, id, auth } = await user(false);
    let b = (await request(app).get("/api/bootstrap").set(auth)).body;
    expect(b.sampleData).toBe(true);
    expect(b.apps.every((a: { status: string }) => !["approved", "sent"].includes(a.status))).toBe(true);
    expect(await dispatchQueued(id)).toBe(0);

    const mine = await Job.create({ userId: id, title: "Frontend Engineer", company: "Realco", source: "Naukri", externalId: "7", applyVia: "form" });
    // An account seeded before jobs were marked as samples.
    await Job.updateMany({ userId: id }, { $unset: { sample: 1 } });
    await request(app).put("/api/profile").set(auth).send({ ...b.profile, experience: [...b.profile.experience, { ...profile.experience[1], id: "mine" }] }).expect(200);
    await request(app).post("/api/sample/clear").set(auth).expect(204);
    b = (await request(app).get("/api/bootstrap").set(auth)).body;
    expect(b.jobs.map((j: { id: string }) => j.id)).toEqual([String(mine._id)]);
    expect(b.apps).toEqual([]);
    expect(b.profile).toMatchObject({ name: u.name, phone: "", skills: [], education: [] });
    expect(b.profile.experience.map((e: { company: string }) => e.company)).toEqual(["Orbit"]);
    expect(b.prefs.roles).toEqual([]);
    expect(b.sampleData).toBe(false);
  });
});

describe("4, 19: changing the resume updates drafts and scores", () => {
  it("flags citations whose line changed, blocks approval, and un-queues approved letters", async () => {
    const { id, auth } = await user();
    const d = await draft(id, auth);
    const queued = await draft(id, auth, { company: "Beta" });
    await Application.updateOne({ _id: queued.id }, { $set: { status: "approved", approvedAt: new Date() } });
    const changed = structuredClone(profile);
    changed.experience[0].lines[0].text = "Answered support tickets.";
    const r = await request(app).put("/api/profile").set(auth).send(changed).expect(200);
    expect(r.body.flaggedDrafts).toBe(2);
    const now = r.body.apps.find((a: { id: string }) => a.id === d.id);
    expect(sentences(now).find((s) => s.cite.kind === "none")!.cite.note).toMatch(/R2 has changed/);
    await request(app).post(`/api/applications/${d.id}/approve`).set(auth).send(yes).expect(422);
    expect((await Application.findById(queued.id))!.status).toBe("drafted");
  });

  it("never reuses the number of a removed line", async () => {
    const { auth } = await user();
    const p = structuredClone(profile);
    p.experience.pop();
    await request(app).put("/api/profile").set(auth).send(p).expect(200);
    p.experience[0].lines.push({ ref: "R4", text: "Something new." });
    const r = await request(app).put("/api/profile").set(auth).send(p).expect(200);
    const lines = r.body.profile.experience[0].lines;
    expect(lines.map((l: { ref: string }) => l.ref).slice(0, 2)).toEqual(["R2", "R3"]);
    expect(Number(lines[2].ref.slice(1))).toBeGreaterThan(4);
  });

  it("scores saved jobs again when skills change", async () => {
    const { auth } = await user();
    const j = (await request(app).post("/api/jobs").set(auth).send({ title: "Dev", company: "Acme", recipient: "a@acme.example", description: "We use Kubernetes and React." }).expect(201)).body.job;
    expect(j.gaps).toEqual(["Kubernetes"]);
    const r = await request(app).put("/api/profile").set(auth).send({ ...profile, skills: ["React", "Kubernetes"] }).expect(200);
    const after = r.body.jobs.find((x: { id: string }) => x.id === j.id);
    expect(after.gaps).toEqual([]);
    expect(after.score).toBeGreaterThan(j.score);
  });
});

describe("5: real jobs can be emailed", () => {
  it("adds a job by hand, drafts it as an email, and refuses duplicates and jobs with no way to apply", async () => {
    const { auth } = await user();
    const body = { title: "MERN Developer", company: "Acme", recipient: "hr@acme.io", description: "- Strong ReactJS experience\n- Express.js and Postgres" };
    const r = await request(app).post("/api/jobs").set(auth).send(body).expect(201);
    expect(r.body.job).toMatchObject({ source: "Manual", applyVia: "email", recipient: "hr@acme.io", matched: ["React.js", "Postgres"], gaps: ["Express.js"] });
    expect(r.body.job.postingText).toBeUndefined();
    await request(app).post("/api/jobs").set(auth).send(body).expect(409);
    await request(app).post("/api/jobs").set(auth).send({ title: "X", company: "Y" }).expect(400);
    await request(app).post("/api/jobs").set(auth).send({ title: "X", company: "Y", url: "javascript:alert(1)" }).expect(400);
    const d = await request(app).post(`/api/jobs/${r.body.job.id}/draft`).set(auth).expect(201);
    expect(d.body.app).toMatchObject({ method: "email", status: "drafted" });
  });

  it("picks up an address only when the posting asks applicants to write to it", () => {
    expect(applyEmail("To apply, send your resume to Jobs@Acme.io today.")).toBe("jobs@acme.io");
    expect(applyEmail("Need a disability accommodation to apply? Email hr@acme.io with your application.")).toBeUndefined();
    expect(applyEmail("Send your CV to privacy@acme.io")).toBeUndefined();
    expect(applyEmail("Questions? Contact press office sam@acme.io")).toBeUndefined();
    expect(applyEmail("Send your CV to jobs@acme.example")).toBeUndefined();
  });
});

describe("7: failed resume reads are reported and can be retried", () => {
  const pdf = Buffer.from("%PDF-1.4 test");
  const upload = (auth: Record<string, string>) => request(app).post("/api/profile/resume").set(auth).set("content-type", "application/pdf").send(pdf);
  it("keeps the profile, saves the failure, and succeeds on retry", async () => {
    const { auth } = await user();
    ai.ready = true;
    ai.parse.mockRejectedValueOnce(new HttpError(503, "ai_busy", "The AI is busy."));
    const r = await upload(auth).expect(200);
    expect(r.body).toMatchObject({ parsed: false, failed: true, resumeFile: { status: "failed", error: "The AI is busy." } });
    const b = (await request(app).get("/api/bootstrap").set(auth)).body;
    expect(b.resumeFile.status).toBe("failed");
    expect(b.profile.experience.length).toBe(2);

    ai.parse.mockResolvedValueOnce({ name: "Asha Rao", headline: "", email: "", phone: "", location: "", link: "", skills: ["Go"], education: [], experience: [{ title: "Intern", company: "Orbit", location: "", dates: "2021", lines: ["New first line.", "Rebuilt the dashboard in React."] }] });
    const ok = await request(app).post("/api/profile/resume/retry").set(auth).expect(200);
    expect(ai.parse.mock.calls[1][0].equals(pdf)).toBe(true);
    expect(ok.body.resumeFile).toMatchObject({ status: "read" });
    expect(ok.body.resumeFile.error).toBeUndefined();
    // The unchanged line keeps its number; the new one gets a number never used before.
    expect(ok.body.profile.experience[0].lines.map((l: { ref: string }) => l.ref)).toEqual(["R5", "R4"]);
  });
  it("treats a PDF with nothing in it as a failure, not an empty profile", async () => {
    const { auth } = await user();
    ai.ready = true;
    ai.parse.mockResolvedValueOnce({ name: "", headline: "", email: "", phone: "", location: "", link: "", skills: [], experience: [], education: [] });
    expect((await upload(auth).expect(200)).body).toMatchObject({ failed: true, profile: { name: "Asha Rao" } });
  });
});

describe("8: Adzuna", () => {
  it("searches India, each city plus remote, merges repeats, and doesn't invent a score", async () => {
    env.ADZUNA_APP_ID = "id";
    env.ADZUNA_APP_KEY = "key";
    try {
      const { id, auth } = await user();
      await Preferences.updateOne({ userId: id }, { $set: { roles: ["Backend Engineer"], locations: ["Bangalore, India", "Pune"], remote: true, salaryMin: 0 } });
      const urls: URL[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (u) => {
        const url = new URL(String(u));
        urls.push(url);
        const where = url.searchParams.get("where");
        const results = where ? [{ id: `a-${where}`, title: "Backend Engineer", company: { display_name: "Kforce" }, location: { display_name: where === "Pune" ? "Pune, Maharashtra" : "Bengaluru, Karnataka" }, redirect_url: "https://adzuna.test/1", description: "Python role.", salary_min: 1200000, salary_max: 1800000 }] : [];
        return new Response(JSON.stringify({ results }), { status: 200 });
      });
      const r = await searchJobsForUser(id);
      expect(urls.map((u) => [u.pathname.split("/")[4], u.searchParams.get("what"), u.searchParams.get("where")])).toEqual([["in", "Backend Engineer", "Bangalore"], ["in", "Backend Engineer", "Pune"], ["in", "Backend Engineer remote", null]]);
      expect(r).toMatchObject({ scanned: 2, added: 1 });
      const job = await Job.findOne({ userId: id, source: "Adzuna" });
      expect(job).toMatchObject({ location: "Bengaluru, Karnataka / Pune, Maharashtra", salary: "₹12L–₹18L" });
      expect(job!.score).toBeUndefined();
      expect(job!.reason).toMatch(/too short to score/);
      const d = await request(app).post(`/api/jobs/${job!._id}/draft`).set(auth).expect(201);
      expect(d.body.app).toMatchObject({ status: "drafted", method: "form" });
      expect((await searchJobsForUser(id)).added).toBe(0);
    } finally {
      env.ADZUNA_APP_ID = env.ADZUNA_APP_KEY = "";
    }
  });
  it("keeps the copy with the most detail when a job is on several sites", () => {
    const p = { externalId: "1", title: "Dev", company: "Acme", location: "Pune", remote: false, url: "", about: "", requirements: [], text: "" };
    expect(mergeDuplicates([{ ...p, source: "Adzuna" }, { ...p, source: "Naukri" }, { ...p, source: "Jooble" }]).map((x) => x.source)).toEqual(["Naukri"]);
    // Without a company there is no telling them apart.
    expect(mergeDuplicates([{ ...p, company: "", source: "Jooble" }, { ...p, company: "", externalId: "2", source: "Jooble" }]).length).toBe(2);
  });
});

describe("9, 10, 11, 13 and company names", () => {
  it("9: allows the upload's X-File-Name header from the frontend's origin", async () => {
    const r = await request(app).options("/api/profile/resume").set("origin", env.CLIENT_URL).set("access-control-request-method", "POST").set("access-control-request-headers", "x-file-name");
    expect(r.headers["access-control-allow-headers"]).toMatch(/x-file-name/i);
  });

  it("10: refuses an empty letter", async () => {
    const { id, auth } = await user();
    const d = await draft(id, auth);
    for (const s of sentences(d)) await request(app).delete(`/api/applications/${d.id}/sentences/${s.id}`).set(auth).expect(200);
    const r = await request(app).post(`/api/applications/${d.id}/approve`).set(auth).send(yes).expect(422);
    expect(r.body.error.message).toMatch(/empty/);
  });

  it("11: Mark applied is logged and leaves the daily cap alone", async () => {
    const { id, auth } = await user();
    const d = await draft(id, auth, { applyVia: "form", recipient: undefined });
    await request(app).post(`/api/applications/${d.id}/approve`).set(auth).send(yes).expect(200);
    const r = await request(app).post(`/api/applications/${d.id}/mark-applied`).set(auth).expect(200);
    expect(r.body.log).toMatchObject({ kind: "sent", receipt: "Applied by you" });
    expect((await request(app).get("/api/bootstrap").set(auth)).body.sentToday).toBe(0);
    await request(app).post(`/api/applications/${d.id}/mark-applied`).set(auth).expect(409);
    expect(await LogEntry.countDocuments({ userId: id, appId: d.id, kind: "sent" })).toBe(1);
  });

  it("13: the letter without AI uses the lines that fit the job, as sentences", async () => {
    const { id, auth } = await user();
    const d = await draft(id, auth);
    const text = sentences(d).map((s) => s.text);
    expect(text).toContain("At Zenlabs, I built REST APIs in Node.js for 500 users.");
    expect(text).toContain("At Orbit, I rebuilt the dashboard in React.");
    expect(text.join(" ")).not.toContain("iPhone");
    expect(asSentence("iPhone Production Yield Monitoring", "Foxconn", false)).toBe("My work at Foxconn covered: iPhone Production Yield Monitoring.");
    expect(asSentence("AWS migration", "X", true)).toBe("My work there also covered: AWS migration.");
  });

  it("shows the employer, not the job board, as the company", () => {
    expect(companyName("Rubrik Job Board")).toBe("Rubrik");
    expect(companyName("Acme Careers")).toBe("Acme");
    expect(companyName("Jobs")).toBe("Jobs");
  });
});

