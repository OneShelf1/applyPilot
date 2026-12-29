/**
 * App state, loaded from and saved to the ApplyPilot API. Every action calls the server; the
 * server re-checks the approval gate (backend/src/shared/gate.ts), so the UI can't bypass it.
 * Failures show a toast and leave the screen as it was.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError } from "./api";
import { useAuth } from "./auth";
import { checkSend } from "./gate";
import { notify, type ToastMsg } from "./notify";
import type { Application, Job, LogEntry, Mailbox, Preferences, Profile, ResumeFile, ServerStatus } from "./types";

interface Store {
  ready: boolean;
  loadError: string | null;
  reload: () => void;
  profile: Profile;
  setProfile: (p: Profile) => Promise<boolean>;
  prefs: Preferences;
  setPrefs: (p: Preferences) => Promise<boolean>;
  jobs: Job[];
  apps: Application[];
  log: LogEntry[];
  sentToday: number;
  jobById: (id: string) => Job | undefined;
  appById: (id: string) => Application | undefined;
  appForJob: (jobId: string) => Application | undefined;
  draftFor: (jobId: string) => Promise<void>;
  /** Jobs whose letter is being written right now. */
  drafting: ReadonlySet<string>;
  addJob: (j: NewJob) => Promise<Record<string, string> | null>;
  sampleData: boolean;
  clearSampleData: () => Promise<void>;
  removeSentence: (appId: string, sentenceId: string) => Promise<void>;
  editSentence: (appId: string, sentenceId: string, text: string) => Promise<void>;
  recheckDraft: (appId: string) => Promise<void>;
  rewriteDraft: (appId: string) => Promise<void>;
  approveAndSend: (appId: string, confirm: { userConfirmed: boolean; attested: boolean; acceptUnchecked?: boolean }) => Promise<boolean>;
  cancelApproval: (appId: string) => Promise<void>;
  reject: (appId: string, reason?: string) => Promise<void>;
  restore: (appId: string) => Promise<void>;
  markAppliedByHand: (appId: string) => Promise<void>;
  deleteEverything: () => Promise<boolean>;
  resumeFile: ResumeFile | null;
  uploadResume: (f: File) => Promise<boolean>;
  retryResume: () => Promise<boolean>;
  removeResumeFile: () => Promise<void>;
  status: ServerStatus | null;
  setMailbox: (m: Mailbox) => void;
  searching: boolean;
  searchNow: () => Promise<void>;
  toast: (t: ToastMsg) => void;
}

/** A job the user adds by hand. */
export interface NewJob {
  title: string;
  company: string;
  location: string;
  url?: string;
  recipient?: string;
  description: string;
}

interface ResumeResult {
  profile: Profile;
  resumeFile: ResumeFile;
  parsed: boolean;
  failed?: boolean;
  notice: string;
  jobs?: Job[];
  apps?: Application[];
  flaggedDrafts?: number;
}

const Ctx = createContext<Store | null>(null);

const emptyProfile: Profile = { name: "", headline: "", email: "", phone: "", location: "", link: "", skills: [], experience: [], education: [] };
const defaultPrefs: Preferences = {
  roles: [], locations: [], remote: true, salaryMin: 0, sources: { Naukri: true, Adzuna: true, Jooble: true }, dailyCap: 10, provider: "claude", searchTime: "7:00 AM",
};

/** The API rejects unknown fields, so strip the server's bookkeeping before saving. */
function pick<T extends object>(obj: T, keys: (keyof T)[]): T {
  return Object.fromEntries(keys.map((k) => [k, obj[k]])) as T;
}
const profileKeys: (keyof Profile)[] = ["name", "headline", "email", "phone", "location", "link", "skills", "experience", "education"];
const prefsKeys: (keyof Preferences)[] = ["roles", "locations", "remote", "salaryMin", "sources", "dailyCap", "provider", "searchTime"];

const failed = (title: string) => (e: unknown) => {
  const err = e as ApiError;
  const fields = err.fields && Object.values(err.fields);
  notify({ title, body: fields?.length ? fields.join(" ") : err.message, tone: "bad" });
};

interface Bootstrap {
  profile: Profile | null;
  prefs: Preferences | null;
  jobs: Job[];
  apps: Application[];
  log: LogEntry[];
  sentToday: number;
  resumeFile: ResumeFile | null;
  sampleData: boolean;
}

const flaggedNote = (n?: number) => (n ? ` ${n} draft${n > 1 ? "s cite" : " cites"} a resume line that changed: check ${n > 1 ? "them" : "it"} again in your queue.` : "");

export function StoreProvider({ children }: { children: ReactNode }) {
  const { status, user, signedOutLocally } = useAuth();
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profile, setProfileState] = useState<Profile>(emptyProfile);
  const [prefs, setPrefsState] = useState<Preferences>(defaultPrefs);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [apps, setApps] = useState<Application[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [sentToday, setSentToday] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [resumeFile, setResumeFile] = useState<ResumeFile | null>(null);
  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [searching, setSearching] = useState(false);
  const [sampleData, setSampleData] = useState(false);
  const [drafting, setDrafting] = useState<ReadonlySet<string>>(new Set());
  const toast = notify;

  // Load everything once signed in; clear it all on sign-out.
  useEffect(() => {
    if (status !== "authed") {
      setReady(false);
      setProfileState(emptyProfile);
      setJobs([]);
      setApps([]);
      setLog([]);
      return;
    }
    let live = true;
    setLoadError(null);
    api<Bootstrap>("/api/bootstrap")
      .then((b) => {
        if (!live) return;
        const next = b.profile ?? { ...emptyProfile, name: user?.name ?? "", email: user?.email ?? "" };
        // Same content keeps the same object, so a background reload never wipes unsaved edits.
        setProfileState((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
        setSampleData(b.sampleData);
        setPrefsState({ ...defaultPrefs, ...(b.prefs ?? {}) });
        setResumeFile(b.resumeFile ?? null);
        setJobs(b.jobs);
        setApps(b.apps);
        setLog(b.log);
        setSentToday(b.sentToday);
        setReady(true);
      })
      .catch((e: ApiError) => live && setLoadError(e.message));
    // What the server can do (AI, Adzuna, mailbox). Not essential: the app works without it.
    api<ServerStatus>("/api/status").then((st) => live && setServerStatus(st), () => undefined);
    return () => {
      live = false;
    };
  }, [status, user?.id, user?.name, user?.email, nonce]);

  // Approvals over the daily cap are sent by the server's queue, not by a click here. While any
  // are waiting, re-load every minute so the screen shows them moving to Sent.
  const hasQueued = apps.some((a) => a.status === "approved");
  useEffect(() => {
    if (status !== "authed" || !hasQueued) return;
    const t = setInterval(() => setNonce((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, [status, hasQueued]);

  // Still being read (e.g. the page was reloaded during an upload): look again every few seconds.
  const reading = resumeFile?.status === "reading";
  useEffect(() => {
    if (status !== "authed" || !reading) return;
    const t = setInterval(() => setNonce((n) => n + 1), 5_000);
    return () => clearInterval(t);
  }, [status, reading]);

  const putApp = useCallback((a: Application) => setApps((xs) => (xs.some((x) => x.id === a.id) ? xs.map((x) => (x.id === a.id ? a : x)) : [a, ...xs])), []);

  const store = useMemo<Store>(() => {
    const jobById = (id: string) => jobs.find((j) => j.id === id);
    const appById = (id: string) => apps.find((a) => a.id === id);
    const appForJob = (jobId: string) => apps.find((a) => a.jobId === jobId);
    const call = <T,>(path: string, method = "POST", body?: unknown) => api<T>(path, { method, body });
    const showResume = (r: ResumeResult) => {
      setProfileState(r.profile);
      setResumeFile(r.resumeFile);
      if (r.jobs) setJobs(r.jobs);
      if (r.apps) setApps(r.apps);
      toast({ title: r.parsed ? "Resume read into your profile" : r.failed ? "Your resume couldn't be read" : "Resume saved", body: r.notice + flaggedNote(r.flaggedDrafts), tone: r.failed ? "bad" : r.parsed && !r.flaggedDrafts ? "ok" : "warn" });
      return !r.failed;
    };

    return {
      ready,
      loadError,
      reload: () => setNonce((n) => n + 1),
      profile,
      prefs,
      jobs,
      apps,
      log,
      sentToday,
      jobById,
      appById,
      appForJob,

      async setProfile(p) {
        try {
          const r = await call<{ profile: Profile; jobs: Job[]; apps: Application[]; flaggedDrafts: number }>("/api/profile", "PUT", pick(p, profileKeys));
          setProfileState(r.profile);
          setJobs(r.jobs);
          setApps(r.apps);
          if (r.flaggedDrafts) toast({ title: "Some drafts need another look", body: flaggedNote(r.flaggedDrafts).trim(), tone: "warn" });
          return true;
        } catch (e) {
          failed("Profile not saved")(e);
          return false;
        }
      },
      async setPrefs(p) {
        try {
          const r = await call<{ prefs: Preferences }>("/api/preferences", "PUT", pick(p, prefsKeys));
          setPrefsState(r.prefs);
          return true;
        } catch (e) {
          failed("Preferences not saved")(e);
          return false;
        }
      },

      async draftFor(jobId) {
        if (drafting.has(jobId)) return;
        const job = jobById(jobId);
        setDrafting((s) => new Set(s).add(jobId));
        try {
          const r = await call<{ app: Application; writer: "claude" | "resume"; notice?: string }>(`/api/jobs/${jobId}/draft`);
          putApp(r.app);
          const flagged = r.app.paragraphs.flatMap((p) => p.sentences).filter((s) => s.cite.kind === "none").length;
          toast({
            title: r.writer === "claude" ? "Draft written and fact-checked" : "Draft ready for review",
            body: `${job?.title} at ${job?.company}. ${r.notice ? `${r.notice} ` : ""}${flagged ? `${flagged} sentence${flagged > 1 ? "s" : ""} couldn't be verified: fix or remove before approving. ` : ""}Nothing is sent until you approve it.`,
            tone: r.notice || flagged ? "warn" : "info",
          });
        } catch (e) {
          failed("Couldn't create the draft")(e);
        } finally {
          setDrafting((s) => new Set([...s].filter((x) => x !== jobId)));
        }
      },
      drafting,
      async addJob(j) {
        try {
          const { job } = await call<{ job: Job }>("/api/jobs", "POST", j);
          setJobs((xs) => [job, ...xs]);
          toast({ title: "Job added", body: `${job.title} at ${job.company}. Draft a letter when you're ready.`, tone: "ok" });
          return null;
        } catch (e) {
          const err = e as ApiError;
          if (!Object.keys(err.fields ?? {}).length) failed("Job not added")(e);
          return err.fields ?? {};
        }
      },
      sampleData,
      async clearSampleData() {
        try {
          await call("/api/sample/clear");
          setNonce((n) => n + 1);
          toast({ title: "Sample data cleared", body: "Only what you added yourself is left.", tone: "ok" });
        } catch (e) {
          failed("Sample data not cleared")(e);
        }
      },
      async removeSentence(appId, sentenceId) {
        try {
          putApp((await call<{ app: Application }>(`/api/applications/${appId}/sentences/${encodeURIComponent(sentenceId)}`, "DELETE")).app);
          toast({ title: "Sentence removed", tone: "ok" });
        } catch (e) {
          failed("Couldn't remove the sentence")(e);
        }
      },
      async editSentence(appId, sentenceId, text) {
        const current = appById(appId)?.paragraphs.flatMap((p) => p.sentences).find((s) => s.id === sentenceId);
        if (!current || current.text === text.trim()) return;
        try {
          if (!text.trim()) throw new ApiError(400, "empty", "A sentence can't be empty. Use Remove sentence instead.");
          const r = await call<{ app: Application; notice?: string }>(`/api/applications/${appId}/sentences/${encodeURIComponent(sentenceId)}`, "PATCH", { text: text.trim() });
          putApp(r.app);
          const cite = r.app.paragraphs.flatMap((p) => p.sentences).find((s) => s.id === sentenceId)?.cite;
          if (cite?.kind === "none") toast({ title: "Your edit isn't backed by your resume", body: cite.note, tone: "bad" });
          else if (cite?.kind === "unchecked") toast({ title: "Edit saved, not fact-checked", body: r.notice, tone: "warn" });
          else toast({ title: "Edit saved and fact-checked", tone: "ok" });
        } catch (e) {
          failed("Edit not saved")(e);
          setNonce((n) => n + 1); // put the server's version back on screen
        }
      },

      async recheckDraft(appId) {
        try {
          const { app } = await call<{ app: Application }>(`/api/applications/${appId}/recheck`);
          putApp(app);
          const left = app.paragraphs.flatMap((p) => p.sentences).filter((s) => s.cite.kind === "none" || s.cite.kind === "unchecked").length;
          toast(left ? { title: `${left} sentence${left > 1 ? "s" : ""} still can't be traced`, body: "Fix the wording, remove it, or add the evidence to your profile.", tone: "warn" } : { title: "Every claim traced to your resume", tone: "ok" });
        } catch (e) {
          failed("Couldn't check the letter")(e);
        }
      },
      async rewriteDraft(appId) {
        try {
          const r = await call<{ app: Application; notice?: string }>(`/api/applications/${appId}/rewrite`);
          putApp(r.app);
          toast({ title: "Draft rewritten", body: r.notice ?? "Written from your current resume and fact-checked.", tone: r.notice ? "warn" : "ok" });
        } catch (e) {
          failed("Draft not rewritten")(e);
        }
      },

      async approveAndSend(appId, confirm) {
        const app = appById(appId);
        if (!app) return false;
        // Same rules as the server, checked first for an instant answer. The server decides.
        const pre = checkSend(app, { ...confirm, sentToday, dailyCap: prefs.dailyCap });
        if (!pre.ok) {
          toast({ title: "Not sent", body: pre.reason, tone: "bad" });
          return false;
        }
        try {
          const r = await call<{ app: Application; outcome: "send" | "queue" | "handoff"; sentToday: number; log?: LogEntry }>(`/api/applications/${appId}/approve`, "POST", confirm);
          putApp(r.app);
          setSentToday(r.sentToday);
          const job = jobById(app.jobId);
          if (r.outcome === "handoff") {
            if (r.log) setLog((xs) => [r.log!, ...xs]);
            toast({ title: "Approved. Submit it yourself", body: `ApplyPilot can't apply to ${job?.company ?? "this employer"} for you. Open the posting from Needs manual, paste your letter, then mark it applied.`, tone: "info" });
          } else if (r.outcome === "queue") {
            toast({ title: "Approved. Waiting for tomorrow", body: `Today's cap of ${prefs.dailyCap} is reached, so this sends first tomorrow.`, tone: "warn" });
          } else {
            if (r.log) setLog((xs) => [r.log!, ...xs]);
            toast({ title: `Application sent to ${job?.company ?? "the employer"}`, body: `${r.sentToday} of ${prefs.dailyCap} today · logged in your activity.`, tone: "ok" });
          }
          return true;
        } catch (e) {
          failed("Not sent")(e);
          setNonce((n) => n + 1); // a failed email puts the draft back in Drafted: show that
          return false;
        }
      },
      async cancelApproval(appId) {
        try {
          putApp((await call<{ app: Application }>(`/api/applications/${appId}/cancel`)).app);
          toast({ title: "Send cancelled", body: "Moved back to Drafted. Nothing was sent.", tone: "info" });
        } catch (e) {
          failed("Couldn't cancel")(e);
        }
      },
      async reject(appId, reason) {
        try {
          putApp((await call<{ app: Application }>(`/api/applications/${appId}/reject`, "POST", reason ? { reason } : {})).app);
          toast({ title: "Draft rejected", body: "Nothing was sent. You'll find it under Rejected.", tone: "info" });
        } catch (e) {
          failed("Couldn't reject")(e);
        }
      },
      async restore(appId) {
        try {
          putApp((await call<{ app: Application }>(`/api/applications/${appId}/restore`)).app);
          toast({ title: "Restored to Drafted", tone: "info" });
        } catch (e) {
          failed("Couldn't restore")(e);
        }
      },
      async markAppliedByHand(appId) {
        try {
          const r = await call<{ app: Application; log: LogEntry }>(`/api/applications/${appId}/mark-applied`);
          putApp(r.app);
          setLog((xs) => [r.log, ...xs]);
          toast({ title: "Marked as applied", body: "Recorded as applied by hand. Not counted against your cap.", tone: "ok" });
        } catch (e) {
          failed("Couldn't update")(e);
        }
      },
      async deleteEverything() {
        try {
          await call("/api/account", "DELETE", { confirm: "DELETE MY DATA" });
          signedOutLocally();
          toast({ title: "All your data was deleted", body: "Your account, resume, profile, jobs, drafts and logs are gone.", tone: "ok" });
          return true;
        } catch (e) {
          failed("Nothing was deleted")(e);
          return false;
        }
      },
      resumeFile,
      async uploadResume(f) {
        try {
          return showResume(await api<ResumeResult>("/api/profile/resume", { method: "POST", body: f, headers: { "X-File-Name": encodeURIComponent(f.name) } }));
        } catch (e) {
          failed("Resume not uploaded")(e);
          return false;
        }
      },
      async retryResume() {
        try {
          return showResume(await call<ResumeResult>("/api/profile/resume/retry"));
        } catch (e) {
          failed("Resume not read")(e);
          return false;
        }
      },
      async removeResumeFile() {
        try {
          await call("/api/profile/resume", "DELETE");
          setResumeFile(null);
          toast({ title: "PDF removed", body: "Your profile stays. Emailed applications won't attach a resume until you upload one.", tone: "info" });
        } catch (e) {
          failed("Couldn't remove the PDF")(e);
        }
      },
      status: serverStatus,
      setMailbox: (m) => setServerStatus((st) => (st ? { ...st, mailbox: m } : st)),
      searching,
      async searchNow() {
        setSearching(true);
        try {
          const { result } = await call<{ result: { added: number; scanned: number; matched: number; problems: string[] } }>("/api/jobs/search");
          toast({
            title: result.added ? `${result.added} new job${result.added > 1 ? "s" : ""} found` : "No new jobs this time",
            body:
              (result.scanned ? `Checked ${result.scanned} postings; ${result.matched} fit your roles and places.` : result.problems.length ? "" : "The job sites returned no postings.") +
              (result.problems.length ? ` ${result.problems.join(" · ")}` : ""),
            tone: result.problems.length ? "warn" : result.added ? "ok" : "info",
          });
          setNonce((n) => n + 1); // new jobs, and the "last searched" time
        } catch (e) {
          failed("Search didn't run")(e);
        } finally {
          setSearching(false);
        }
      },
      toast,
    };
  }, [ready, loadError, profile, prefs, jobs, apps, log, sentToday, toast, putApp, signedOutLocally, resumeFile, serverStatus, searching, drafting, sampleData]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside <StoreProvider>");
  return s;
}
