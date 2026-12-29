import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { connectDb, disconnectDb } from "../src/db.js";
import { outbox } from "../src/lib/mailer.js";
import { Application, Job, Preferences, Profile } from "../src/models/app-data.js";
import { dispatchQueued } from "../src/services/dispatch.js";
import { User } from "../src/models/user.js";

let mongo: MongoMemoryServer | undefined;
const app = createApp();
const ORIGIN = "http://localhost:5173";
const PASSWORD = "Correct-Horse-9";

// Uses MONGODB_TEST_URI (e.g. the Docker MongoDB) when set, otherwise an in-memory server.
// Either way the tests get a fresh, throwaway database.
beforeAll(async () => {
  const base = process.env.MONGODB_TEST_URI ?? (mongo = await MongoMemoryServer.create()).getUri();
  const url = new URL(base);
  url.pathname = `/applypilot_test_${Date.now()}_${process.pid}`;
  await connectDb(url.toString());
});
afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await disconnectDb();
  await mongo?.stop();
});
beforeEach(() => {
  outbox.length = 0;
});

const tokenFrom = (text: string) => /token=([A-Za-z0-9_-]{43})/.exec(text)?.[1] ?? "";
const refreshCookie = (res: request.Response) =>
  ([] as string[]).concat(res.headers["set-cookie"] ?? []).find((c) => c.startsWith("ap_rt="))?.split(";")[0] ?? "";

/** Sign up + click the email link → { accessToken, cookie }. */
async function signUp(email: string, name = "Test User") {
  await request(app).post("/api/auth/register").send({ name, email, password: PASSWORD, acceptTerms: true }).expect(202);
  const mail = outbox.find((m) => m.to === email && m.subject.startsWith("Confirm"))!;
  const res = await request(app).post("/api/auth/verify-email").send({ token: tokenFrom(mail.text) }).expect(200);
  return { accessToken: res.body.accessToken as string, cookie: refreshCookie(res) };
}

/** Pretend `n` emails already went out today. */
const alreadySent = (userId: mongoose.Types.ObjectId, n: number) =>
  Application.insertMany(Array.from({ length: n }, () => ({ userId, jobId: new mongoose.Types.ObjectId(), status: "sent", method: "email", sentAt: new Date(), paragraphs: [] })));

describe("email validation at sign-up", () => {
  const reg = (body: object) => request(app).post("/api/auth/register").send({ name: "Ann Lee", password: PASSWORD, acceptTerms: true, ...body });

  it.each([
    ["plainaddress", "valid email"],
    ["a@b", "valid email"],
    ["two..dots@example.com", "valid email"],
    [".lead@example.com", "valid email"],
    ["x@-bad.com", "valid email"],
    ["someone@mailinator.com", "Disposable"],
    ["someone@sub.mailinator.com", "Disposable"],
  ])("rejects %s", async (email, msg) => {
    const res = await reg({ email }).expect(400);
    expect(res.body.error.details.fields.email).toContain(msg);
  });

  it("normalises case and whitespace", async () => {
    await reg({ email: "  Mixed.Case@Example.COM " }).expect(202);
    expect(await User.findOne({ email: "mixed.case@example.com" })).not.toBeNull();
  });
});

describe("password and body validation", () => {
  const reg = (body: object) => request(app).post("/api/auth/register").send({ name: "Ann Lee", email: "ann@example.com", acceptTerms: true, ...body });

  it.each([
    ["seven77", "at least 8"],
    ["Password123", "too common"],
    ["12345678", "too common"],
    ["aaaaaaaaaa", "too common"],
  ])("rejects weak password %s", async (password, msg) => {
    const res = await reg({ password }).expect(400);
    expect(res.body.error.details.fields.password).toContain(msg);
  });

  it.each(["mangotree", "ann@2026", "24681357"])("accepts a simple password of 8 or more characters: %s", async (password) => {
    await reg({ email: `simple-${password.replace(/\W/g, "")}@example.com`, password }).expect(202);
  });

  it("rejects unknown fields and requires accepting terms", async () => {
    const res = await reg({ password: PASSWORD, isAdmin: true, acceptTerms: false }).expect(400);
    expect(JSON.stringify(res.body.error.details.fields)).toMatch(/isAdmin|terms/);
  });

  it("blocks NoSQL operator injection in login", async () => {
    await request(app).post("/api/auth/login").send({ email: { $ne: null }, password: { $ne: null } }).expect(400);
  });

  it("rejects malformed JSON cleanly", async () => {
    const res = await request(app).post("/api/auth/login").set("content-type", "application/json").send("{bad").expect(400);
    expect(res.body.error.code).toBe("bad_json");
  });
});

describe("email sign-up, verification and login", () => {
  it("requires email confirmation before login", async () => {
    await request(app).post("/api/auth/register").send({ name: "Bo Chen", email: "bo@example.com", password: PASSWORD, acceptTerms: true }).expect(202);
    expect(outbox[0].subject).toMatch(/Confirm your email/);
    const res = await request(app).post("/api/auth/login").send({ email: "bo@example.com", password: PASSWORD }).expect(403);
    expect(res.body.error.code).toBe("email_not_verified");
  });

  it("verifies, signs in, and the link only works once", async () => {
    await request(app).post("/api/auth/register").send({ name: "Cy Diaz", email: "cy@example.com", password: PASSWORD, acceptTerms: true }).expect(202);
    const token = tokenFrom(outbox[0].text);
    const res = await request(app).post("/api/auth/verify-email").send({ token }).expect(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user).toMatchObject({ email: "cy@example.com", emailVerified: true, hasPassword: true });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(refreshCookie(res)).toMatch(/^ap_rt=/);
    expect(String(res.headers["set-cookie"])).toMatch(/HttpOnly/);
    await request(app).post("/api/auth/verify-email").send({ token }).expect(400);
  });

  it("tells people who already have an account, and changes nothing", async () => {
    await signUp("dee@example.com");
    outbox.length = 0;
    const again = () => request(app).post("/api/auth/register").send({ name: "Imposter X", email: "DEE@example.com", password: "Other-Pass-77", acceptTerms: true });
    const res = await again().expect(409);
    expect(res.body.error).toMatchObject({ code: "account_exists", message: expect.stringContaining("already have an account") });
    expect(outbox).toHaveLength(0);
    expect(await User.countDocuments({ email: "dee@example.com" })).toBe(1);
    await request(app).post("/api/auth/login").send({ email: "dee@example.com", password: PASSWORD }).expect(200); // the old password still works

    await User.updateOne({ email: "dee@example.com" }, { $unset: { passwordHash: 1 }, $set: { providers: [{ provider: "google", subject: "g-dee" }] } });
    const google = await again().expect(409);
    expect(google.body.error).toMatchObject({ code: "account_exists_oauth", message: expect.stringContaining("Google button") });
  });

  it("sends a new link when someone signs up again before confirming", async () => {
    const body = { name: "Bea Fox", email: "bea@example.com", password: PASSWORD, acceptTerms: true };
    await request(app).post("/api/auth/register").send(body).expect(202);
    outbox.length = 0;
    await request(app).post("/api/auth/register").send(body).expect(202);
    expect(outbox).toHaveLength(1);
  });

  it("logs in with the right password and gives the same error for wrong password or unknown email", async () => {
    await signUp("eve@example.com");
    await request(app).post("/api/auth/login").send({ email: "EVE@example.com", password: PASSWORD }).expect(200);
    const a = await request(app).post("/api/auth/login").send({ email: "eve@example.com", password: "Wrong-Pass-11" }).expect(401);
    const b = await request(app).post("/api/auth/login").send({ email: "nobody@example.com", password: "Wrong-Pass-11" }).expect(401);
    expect(a.body.error).toEqual(b.body.error);
  });

  it("locks the account after 5 failed attempts", async () => {
    await signUp("fay@example.com");
    for (let i = 0; i < 5; i++) await request(app).post("/api/auth/login").send({ email: "fay@example.com", password: "Wrong-Pass-11" });
    const res = await request(app).post("/api/auth/login").send({ email: "fay@example.com", password: PASSWORD }).expect(423);
    expect(res.body.error.code).toBe("account_locked");
  });
});

describe("JWT sessions", () => {
  it("protects routes and rejects missing, tampered and wrong-secret tokens", async () => {
    const { accessToken } = await signUp("gus@example.com");
    await request(app).get("/api/auth/me").expect(401);
    await request(app).get("/api/auth/me").set("authorization", `Bearer ${accessToken}`).expect(200);
    const [h, p, s] = accessToken.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, "base64url").toString()), sub: "000000000000000000000000" })).toString("base64url");
    await request(app).get("/api/auth/me").set("authorization", `Bearer ${h}.${forged}.${s}`).expect(401);
    await request(app).get("/api/auth/me").set("authorization", `Bearer ${h}.${p}.AAAA`).expect(401);
  });

  it("rotates refresh tokens and revokes the family when an old one is reused", async () => {
    const { cookie: first } = await signUp("hal@example.com");
    const r1 = await request(app).post("/api/auth/refresh").set("origin", ORIGIN).set("cookie", first).expect(200);
    const second = refreshCookie(r1);
    expect(second).not.toBe(first);
    expect(r1.body.accessToken).toBeTruthy();

    // Attacker on another device replays the first (already used) token → whole family revoked.
    const replay = await request(app).post("/api/auth/refresh").set("origin", ORIGIN).set("user-agent", "attacker/1.0").set("cookie", first).expect(401);
    expect(replay.body.error.code).toBe("session_revoked");
    await request(app).post("/api/auth/refresh").set("origin", ORIGIN).set("cookie", second).expect(401);
  });

  it("treats a same-browser double refresh as a race: no token issued, session kept", async () => {
    const { cookie: first } = await signUp("hank@example.com");
    const r1 = await request(app).post("/api/auth/refresh").set("origin", ORIGIN).set("cookie", first).expect(200);
    const race = await request(app).post("/api/auth/refresh").set("origin", ORIGIN).set("cookie", first).expect(401);
    expect(race.body.error.code).toBe("refresh_race");
    expect(race.body.accessToken).toBeUndefined();
    await request(app).post("/api/auth/refresh").set("origin", ORIGIN).set("cookie", refreshCookie(r1)).expect(200);
  });

  it("refuses refresh from another site (CSRF)", async () => {
    const { cookie } = await signUp("ivy@example.com");
    const res = await request(app).post("/api/auth/refresh").set("origin", "https://evil.example").set("cookie", cookie).expect(403);
    expect(res.body.error.code).toBe("bad_origin");
  });

  it("logout ends the session; logout-all kills access tokens too", async () => {
    const a = await signUp("jo@example.com");
    await request(app).post("/api/auth/logout").set("origin", ORIGIN).set("cookie", a.cookie).expect(204);
    await request(app).post("/api/auth/refresh").set("origin", ORIGIN).set("cookie", a.cookie).expect(401);

    const login = await request(app).post("/api/auth/login").send({ email: "jo@example.com", password: PASSWORD }).expect(200);
    await request(app).post("/api/auth/logout-all").set("authorization", `Bearer ${login.body.accessToken}`).expect(204);
    await request(app).get("/api/auth/me").set("authorization", `Bearer ${login.body.accessToken}`).expect(401);
  });
});

describe("password reset", () => {
  it("resets with the emailed link, signs out other sessions, and the old password stops working", async () => {
    const { cookie } = await signUp("kim@example.com");
    outbox.length = 0;
    await request(app).post("/api/auth/forgot-password").send({ email: "kim@example.com" }).expect(202);
    await request(app).post("/api/auth/forgot-password").send({ email: "ghost@example.com" }).expect(202); // same answer
    expect(outbox).toHaveLength(1);
    const token = tokenFrom(outbox[0].text);
    await request(app).post("/api/auth/reset-password").send({ token, password: "Brand-New-Pass-5" }).expect(200);
    await request(app).post("/api/auth/refresh").set("origin", ORIGIN).set("cookie", cookie).expect(401);
    await request(app).post("/api/auth/login").send({ email: "kim@example.com", password: PASSWORD }).expect(401);
    await request(app).post("/api/auth/login").send({ email: "kim@example.com", password: "Brand-New-Pass-5" }).expect(200);
    await request(app).post("/api/auth/reset-password").send({ token, password: "Another-Pass-66" }).expect(400);
  });
});

describe("Google / LinkedIn sign-in", () => {
  it("lists configured providers", async () => {
    const res = await request(app).get("/api/auth/providers").expect(200);
    expect(res.body).toEqual({ email: true, google: true, linkedin: false });
  });

  it("redirects to Google with state, nonce and PKCE, and sets a state cookie", async () => {
    const res = await request(app).get("/api/auth/google").expect(302);
    const url = new URL(res.headers.location);
    expect(url.origin).toBe("https://accounts.google.com");
    for (const k of ["state", "nonce", "code_challenge"]) expect(url.searchParams.get(k)).toBeTruthy();
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:4000/api/auth/google/callback");
    expect(String(res.headers["set-cookie"])).toMatch(/ap_oauth=.*HttpOnly/);
  });

  it("rejects a callback whose state doesn't match (CSRF)", async () => {
    const start = await request(app).get("/api/auth/google");
    const cookie = String(start.headers["set-cookie"]).split(";")[0];
    const res = await request(app).get("/api/auth/google/callback?code=abc&state=not-the-state").set("cookie", cookie).expect(303);
    expect(res.headers.location).toBe("http://localhost:5173/auth/callback?status=error&reason=invalid_state");
  });

  it("sends unconfigured LinkedIn back to the app with a clear reason", async () => {
    const res = await request(app).get("/api/auth/linkedin").expect(303);
    expect(res.headers.location).toContain("reason=provider_not_configured");
  });
});

describe("approval gate on the server", () => {
  it("enforces honesty, attestation and the daily cap, and keeps users apart", async () => {
    const { accessToken } = await signUp("lou@example.com", "Lou Park");
    const auth = { authorization: `Bearer ${accessToken}` };
    const boot = await request(app).get("/api/bootstrap").set(auth).expect(200);
    expect(boot.body.jobs.length).toBe(12);
    expect(boot.body.profile.name).toBe("Lou Park");
    expect(boot.body.sentToday).toBe(0); // the demo never pretends something was sent
    await alreadySent((await User.findOne({ email: "lou@example.com" }))!._id, 2);

    const flagged = boot.body.apps.find((a: { status: string; paragraphs: { sentences: { cite: { kind: string } }[] }[] }) =>
      a.status === "drafted" && a.paragraphs.some((p) => p.sentences.some((s) => s.cite.kind === "none")),
    );
    const approve = (body: object) => request(app).post(`/api/applications/${flagged.id}/approve`).set(auth).send(body);

    let res = await approve({ userConfirmed: true, attested: true }).expect(422);
    expect(res.body.error.message).toMatch(/unsupported claim/);

    for (const p of flagged.paragraphs)
      for (const s of p.sentences)
        if (s.cite.kind === "none") {
          const del = await request(app).delete(`/api/applications/${flagged.id}/sentences/${s.id}`).set(auth).expect(200);
          // The response is what the UI shows, so it must already be without the sentence.
          const ids = del.body.app.paragraphs.flatMap((p: { sentences: { id: string }[] }) => p.sentences.map((x) => x.id));
          expect(ids).not.toContain(s.id);
        }
    await request(app).delete(`/api/applications/${flagged.id}/sentences/no-such-sentence`).set(auth).expect(404);

    res = await approve({ userConfirmed: true, attested: false }).expect(422);
    expect(res.body.error.message).toMatch(/true/);
    await approve({ attested: true }).expect(400); // userConfirmed is mandatory

    // Another user can't see or send it.
    const other = await signUp("mo@example.com");
    await request(app).post(`/api/applications/${flagged.id}/approve`).set({ authorization: `Bearer ${other.accessToken}` }).send({ userConfirmed: true, attested: true }).expect(404);

    // Cap of 3 with 2 already sent today: this one sends, the next one queues.
    const prefs = { ...boot.body.prefs };
    for (const k of ["id", "createdAt", "updatedAt"]) delete prefs[k];
    await request(app).put("/api/preferences").set(auth).send({ ...prefs, dailyCap: 3 }).expect(200);
    res = await approve({ userConfirmed: true, attested: true }).expect(200);
    expect(res.body).toMatchObject({ outcome: "send", sentToday: 3 });
    await approve({ userConfirmed: true, attested: true }).expect(422); // already sent: can't send twice

    const next = boot.body.apps.find((a: { status: string; id: string; method: string; paragraphs: { sentences: { cite: { kind: string } }[] }[] }) =>
      a.status === "drafted" && a.method === "email" && a.id !== flagged.id && !a.paragraphs.some((p) => p.sentences.some((s) => s.cite.kind === "none")),
    );
    res = await request(app).post(`/api/applications/${next.id}/approve`).set(auth).send({ userConfirmed: true, attested: true }).expect(200);
    expect(res.body.outcome).toBe("queue");

    const manual = boot.body.apps.find((a: { status: string }) => a.status === "manual");
    res = await request(app).post(`/api/applications/${manual.id}/approve`).set(auth).send({ userConfirmed: true, attested: true }).expect(422);
    expect(res.body.error.message).toMatch(/manual|by hand|can't be sent/);
  });

  it("sends queued approvals once the cap has room, oldest first, and never twice", async () => {
    const { accessToken } = await signUp("pia@example.com");
    const auth = { authorization: `Bearer ${accessToken}` };
    const boot = await request(app).get("/api/bootstrap").set(auth).expect(200);
    const userId = (await User.findOne({ email: "pia@example.com" }))!._id;
    const prefs = { ...boot.body.prefs };
    for (const k of ["id", "createdAt", "updatedAt"]) delete prefs[k];
    const setCap = (dailyCap: number) => request(app).put("/api/preferences").set(auth).send({ ...prefs, dailyCap }).expect(200);

    // Cap 2, 2 already sent today: an earlier approval and a new one both wait.
    await alreadySent(userId, 2);
    await setCap(2);
    const clean = boot.body.apps.filter((a: { status: string; method: string; paragraphs: { sentences: { cite: { kind: string } }[] }[] }) =>
      a.status === "drafted" && a.method === "email" && !a.paragraphs.some((p) => p.sentences.some((s) => s.cite.kind === "none")),
    );
    await Application.updateOne({ _id: clean[1].id }, { $set: { status: "approved", approvedAt: new Date(Date.now() - 3_600_000) } });
    const res = await request(app).post(`/api/applications/${clean[0].id}/approve`).set(auth).send({ userConfirmed: true, attested: true }).expect(200);
    expect(res.body.outcome).toBe("queue");
    expect(await dispatchQueued(userId)).toBe(0);

    // Room for one more: exactly one goes, the older approval.
    await setCap(3);
    expect(await dispatchQueued(userId)).toBe(1);
    expect(await Application.countDocuments({ userId, status: "approved" })).toBe(1);
    expect(await Application.findById(clean[0].id).then((a) => a!.status)).toBe("approved");

    // More room: the rest goes, and a second run sends nothing.
    await setCap(10);
    const [a, b] = await Promise.all([dispatchQueued(userId), dispatchQueued(userId)]);
    expect(a + b).toBe(1);
    expect(await Application.countDocuments({ userId, status: "approved" })).toBe(0);
    const after = await request(app).get("/api/bootstrap").set(auth).expect(200);
    expect(after.body.sentToday).toBe(4);
    expect(after.body.log.filter((l: { approval: string }) => /from the queue/.test(l.approval)).length).toBe(2);
  });

  it("drafts from resume lines for a job without one; rejecting clears the approval", async () => {
    const { accessToken } = await signUp("raj@example.com");
    const auth = { authorization: `Bearer ${accessToken}` };
    const boot = await request(app).get("/api/bootstrap").set(auth).expect(200);
    const taken = new Set(boot.body.apps.map((a: { jobId: string }) => a.jobId));
    const free = boot.body.jobs.find((j: { id: string }) => !taken.has(j.id));
    const res = await request(app).post(`/api/jobs/${free.id}/draft`).set(auth).expect(201);
    expect(res.body.app.status).toBe("drafted");
    await request(app).post(`/api/jobs/${free.id}/draft`).set(auth).expect(409);

    const approved = boot.body.apps.find((a: { status: string }) => a.status === "drafted");
    await Application.updateOne({ _id: approved.id }, { $set: { status: "approved", approvedAt: new Date() } });
    await request(app).post(`/api/applications/${approved.id}/reject`).set(auth).send({}).expect(200);
    const restored = await request(app).post(`/api/applications/${approved.id}/restore`).set(auth).expect(200);
    expect(restored.body.app.status).toBe("drafted");
    expect(restored.body.app.approvedAt).toBeUndefined();
  });

  it("validates preferences and deletes everything only with the typed phrase", async () => {
    const { accessToken, cookie } = await signUp("ned@example.com");
    const auth = { authorization: `Bearer ${accessToken}` };
    const boot = await request(app).get("/api/bootstrap").set(auth);
    const prefs = { ...boot.body.prefs };
    for (const k of ["id", "createdAt", "updatedAt"]) delete prefs[k];
    const bad = await request(app).put("/api/preferences").set(auth).send({ ...prefs, dailyCap: 500 }).expect(400);
    expect(bad.body.error.details.fields.dailyCap).toMatch(/25/);

    const exp = await request(app).get("/api/export").set(auth).expect(200);
    expect(exp.headers["content-disposition"]).toMatch(/attachment; filename="?applypilot-data-/);
    expect(exp.body.account.email).toBe("ned@example.com");
    expect(exp.body.account.passwordHash).toBeUndefined();
    expect(exp.body.applications.length).toBe(boot.body.apps.length);
    expect(exp.body.profile.experience.length).toBeGreaterThan(0);
    await request(app).get("/api/export").expect(401);

    await request(app).delete("/api/account").set(auth).send({ confirm: "delete" }).expect(400);
    await request(app).delete("/api/account").set(auth).send({ confirm: "DELETE MY DATA" }).expect(204);
    expect(await User.findOne({ email: "ned@example.com" })).toBeNull();
    await request(app).post("/api/auth/refresh").set("origin", ORIGIN).set("cookie", cookie).expect(401);
  });
});

describe("resume privacy", () => {
  it("stores the profile encrypted: the raw database document has no readable resume", async () => {
    const { accessToken } = await signUp("ola@example.com", "Ola Svensson");
    const boot = await request(app).get("/api/bootstrap").set({ authorization: `Bearer ${accessToken}` }).expect(200);
    expect(boot.body.profile.name).toBe("Ola Svensson");
    const raw = await mongoose.connection.collection("profiles").findOne({});
    expect(raw).toBeTruthy();
    const dump = JSON.stringify(await mongoose.connection.collection("profiles").find({}).toArray());
    expect(dump).not.toContain("Ola Svensson");
    expect(dump).not.toContain("Fieldnote"); // a company from the sample resume
  });
});

describe("sending for real: forms, sample addresses, the user's mailbox", () => {
  type App = { id: string; status: string; method: string; jobId: string; paragraphs: { sentences: { cite: { kind: string } }[] }[] };
  const clean = (a: App) => a.status === "drafted" && !a.paragraphs.some((p) => p.sentences.some((s) => s.cite.kind === "none"));

  it("hands form applications back to the user instead of pretending to submit them", async () => {
    const { accessToken } = await signUp("form.user@example.com");
    const auth = { authorization: `Bearer ${accessToken}` };
    const boot = await request(app).get("/api/bootstrap").set(auth).expect(200);
    const form = boot.body.apps.find((a: App) => clean(a) && a.method === "form");
    const res = await request(app).post(`/api/applications/${form.id}/approve`).set(auth).send({ userConfirmed: true, attested: true }).expect(200);
    expect(res.body.outcome).toBe("handoff");
    expect(res.body.app.status).toBe("manual");
    expect(res.body.sentToday).toBe(boot.body.sentToday); // doesn't count against the cap
    expect(res.body.log.receipt).toMatch(/Nothing was submitted/);
  });

  it("records sample addresses without emailing them; real addresses need a connected mailbox", async () => {
    const { accessToken } = await signUp("mail.user@example.com", "Gus Ortiz");
    const auth = { authorization: `Bearer ${accessToken}` };
    const boot = await request(app).get("/api/bootstrap").set(auth).expect(200);
    const demo = boot.body.apps.find((a: App) => clean(a) && a.method === "email");
    outbox.length = 0; // drop the sign-up confirmation
    let res = await request(app).post(`/api/applications/${demo.id}/approve`).set(auth).send({ userConfirmed: true, attested: true }).expect(200);
    expect(res.body.outcome).toBe("send");
    expect(res.body.log.receipt).toMatch(/Demo/);
    expect(outbox).toHaveLength(0);

    // A real employer address.
    const userId = (await User.findOne({ email: "mail.user@example.com" }))!._id;
    const job = await Job.create({ userId, title: "Frontend Engineer", company: "Realco", source: "Greenhouse", applyVia: "email", recipient: "jobs@realco.io", score: 80 });
    const draft = await request(app).post(`/api/jobs/${job._id}/draft`).set(auth).expect(201);
    expect(draft.body.writer).toBe("resume"); // no AI key in tests
    expect(draft.body.notice).toMatch(/AI isn't set up/);
    const approveReal = () => request(app).post(`/api/applications/${draft.body.app.id}/approve`).set(auth).send({ userConfirmed: true, attested: true });

    res = await approveReal().expect(400);
    expect(res.body.error.message).toMatch(/Connect your mailbox/);
    expect((await Application.findById(draft.body.app.id))!.status).toBe("drafted"); // back to drafted, nothing sent

    // Connect a mailbox (the provider login check is skipped in tests), then it really sends.
    const bad = await request(app).put("/api/mailbox").set(auth).send({ host: "smtp.realco.io", port: 22, secure: false, user: "gus@realco.io", pass: "x", fromName: "Gus" }).expect(400);
    expect(bad.body.error.details.fields.port).toMatch(/587/);
    const mb = await request(app).put("/api/mailbox").set(auth).send({ host: "smtp.realco.io", port: 587, secure: false, user: "gus@realco.io", pass: "app-password-1", fromName: "Gus Ortiz" }).expect(200);
    expect(mb.body.mailbox).toMatchObject({ connected: true, user: "gus@realco.io" });
    expect(JSON.stringify(mb.body)).not.toContain("app-password-1");
    const raw = await mongoose.connection.collection("mailaccounts").findOne({});
    expect(JSON.stringify(raw)).not.toContain("app-password-1"); // encrypted at rest

    res = await approveReal().expect(200);
    expect(res.body.outcome).toBe("send");
    expect(outbox.map((m) => m.to)).toEqual(["jobs@realco.io"]);
    expect(outbox[0].subject).toBe("Application: Frontend Engineer — Gus Ortiz");
    expect(outbox[0].text).toContain("Dear Realco hiring team,");

    await request(app).post("/api/mailbox/test").set(auth).expect(200);
    await request(app).delete("/api/mailbox").set(auth).expect(204);
    expect((await request(app).get("/api/mailbox").set(auth)).body.mailbox.connected).toBe(false);
  });
});

describe("resume upload", () => {
  it("accepts only PDFs, stores the file encrypted, and says when AI isn't available to read it", async () => {
    const { accessToken } = await signUp("resume.user@example.com");
    const auth = { authorization: `Bearer ${accessToken}` };
    await request(app).post("/api/profile/resume").set(auth).set("content-type", "application/pdf").send(Buffer.from("not a pdf")).expect(400);
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\nSECRET-RESUME-MARKER\n%%EOF");
    const res = await request(app).post("/api/profile/resume").set(auth).set("content-type", "application/pdf").set("x-file-name", "Hal%20CV.pdf").send(pdf).expect(200);
    expect(res.body).toMatchObject({ parsed: false, resumeFile: { name: "Hal CV.pdf", size: pdf.length } });
    const doc = await mongoose.connection.collection("profiles").findOne({ userId: (await User.findOne({ email: "resume.user@example.com" }))!._id });
    expect(doc!.pdfEnc).toBeTruthy();
    expect(JSON.stringify(doc)).not.toContain("SECRET-RESUME-MARKER");
    expect((await request(app).get("/api/bootstrap").set(auth)).body.resumeFile.name).toBe("Hal CV.pdf");
    await request(app).delete("/api/profile/resume").set(auth).expect(204);
    expect((await Profile.findById(doc!._id).select("+pdfEnc"))!.pdfEnc).toBeUndefined();
    const status = await request(app).get("/api/status").set(auth).expect(200);
    expect(status.body.ai.ready).toBe(false);
  });
});

const naukri = (o: object) => ({ company: { name: "Acme" }, locations: [{ label: "Bengaluru" }], url: "https://www.naukri.com/job-1", ...o });
const useNaukri = () => {
  beforeEach(() => void (env.APIFY_TOKEN = "test-token"));
  afterEach(() => {
    env.APIFY_TOKEN = "";
    vi.restoreAllMocks();
  });
};

describe("job search", () => {
  useNaukri();

  it("reads Naukri through Apify, keeps matching roles, scores them, and never adds a job twice", async () => {
    const { accessToken } = await signUp("search.user@example.com");
    const auth = { authorization: `Bearer ${accessToken}` };
    const boot = await request(app).get("/api/bootstrap").set(auth).expect(200);
    const prefs = { ...boot.body.prefs };
    for (const k of ["id", "createdAt", "updatedAt"]) delete prefs[k];
    // Settings saved by an older version are accepted, and its retired sites are dropped.
    const saved = await request(app).put("/api/preferences").set(auth).send({ ...prefs, locations: [], country: "us", companies: { greenhouse: ["acme"], lever: [] }, sources: { ...prefs.sources, Greenhouse: true } }).expect(200);
    expect(saved.body.prefs.sources).toEqual({ Naukri: true, Adzuna: true, Jooble: true });
    // The sample profile's salary floor is in dollars.
    await Preferences.updateOne({ _id: saved.body.prefs.id }, { $set: { salaryMin: 0 } });

    const board = [
      naukri({ id: "1", title: "Senior Front-End Engineer", description: { full: "<p>Build our React and TypeScript app with a focus on accessibility and performance for millions of users every single day.</p><ul><li>5+ years of React and TypeScript</li><li>Experience with Kubernetes in production</li></ul>" }, salary: { currency: "INR", minimum: 1200000, maximum: 1800000 } }),
      naukri({ id: "2", title: "Account Executive", description: { full: "Sales." } }),
      naukri({ id: "3", title: "Frontend Engineer Intern (Summer 2027)", description: { full: "React." } }),
      naukri({ id: "4", title: "Frontend Engineer", company: { name: "Gulf Co" }, locations: [{ label: "Dubai" }], description: { full: "React." } }),
    ];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify(board), { status: 200, headers: { "content-type": "application/json" } }));

    let res = await request(app).post("/api/jobs/search").set(auth).expect(200);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("api.apify.com/v2/acts/valig~naukri-jobs-scraper/run-sync-get-dataset-items");
    expect(String(url)).not.toContain("test-token"); // the token travels in a header, never the URL
    expect(init!.headers).toMatchObject({ authorization: "Bearer test-token" });
    expect(res.body.result).toMatchObject({ matched: 1, added: 1, problems: [] }); // the internship and the job in Dubai are skipped
    const job = await Job.findOne({ userId: (await User.findOne({ email: "search.user@example.com" }))!._id, externalId: "1" });
    expect(job).toMatchObject({ title: "Senior Front-End Engineer", source: "Naukri", location: "Bengaluru", salary: "₹12L–₹18L", applyVia: "form", applyUrl: "https://www.naukri.com/job-1" });
    expect(job!.matched).toEqual(expect.arrayContaining(["TypeScript", "React"]));
    expect(job!.gaps).toContain("Kubernetes");
    expect(job!.requirements!.length).toBe(2);

    await request(app).post("/api/jobs/search").set(auth).expect(429); // at most once a minute
    const { searchJobsForUser } = await import("../src/services/job-search.js");
    const again = await searchJobsForUser(job!.userId);
    expect(again.added).toBe(0); // same posting isn't added twice
  });
});

describe("job scoring details", () => {
  useNaukri();
  it("doesn't count the company's own name as a skill, or common English words as gaps", async () => {
    const { accessToken } = await signUp("score.user@example.com");
    const auth = { authorization: `Bearer ${accessToken}` };
    const boot = await request(app).get("/api/bootstrap").set(auth).expect(200);
    const prefs = { ...boot.body.prefs };
    for (const k of ["id", "createdAt", "updatedAt"]) delete prefs[k];
    await request(app).put("/api/preferences").set(auth).send({ ...prefs, locations: [] }).expect(200);
    const board = [naukri({ id: "9", title: "Frontend Engineer", company: { name: "Figma" }, description: { full: "At Figma we go to market with React. Spring launch planning." } })];
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify(board), { status: 200 }));
    const { searchJobsForUser } = await import("../src/services/job-search.js");
    const userId = (await User.findOne({ email: "score.user@example.com" }))!._id;
    expect((await searchJobsForUser(userId)).added).toBe(1);
    const job = await Job.findOne({ userId, externalId: "9" });
    expect(job!.matched).toEqual(["React"]); // not "Figma"
    expect(job!.gaps).toEqual([]); // no "Go" or "Spring"
  });
});
