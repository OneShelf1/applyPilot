export type Source = "Naukri" | "Adzuna" | "Jooble";
/** Where a job came from: a searched source, or "Manual" when the user added it. */
export type JobSource = Source | "Manual" | "Greenhouse" | "Lever"; // the last two are only on old applications
export type SendMethod = "email" | "form";
export type AppStatus = "drafted" | "approved" | "sent" | "rejected" | "manual";
/** "claude" is the stored id for "AI on" (now Gemini), kept so saved data stays valid. */
export type AiProvider = "claude" | "local" | "off";

export interface Job {
  id: string;
  title: string;
  company: string;
  location: string;
  salary?: string;
  source: JobSource;
  foundAt: string; // ISO
  score?: number; // 0–100; missing when the posting says too little to score
  matched: string[];
  gaps: string[];
  reason: string;
  /** How an application could be submitted. "manual" = LinkedIn/Indeed/CAPTCHA: never automated. */
  applyVia: SendMethod | "manual";
  manualReason?: string;
  applyUrl?: string;
  recipient?: string;
  about?: string;
  requirements?: { text: string; matched: boolean }[];
  sample?: boolean;
}

/**
 * Where a sentence in a draft came from. "none" means the fact-checker could not trace it;
 * "unchecked" means the user edited it and the fact-checker hasn't been able to check it.
 */
export type Citation =
  | { kind: "resume"; ref: string }
  | { kind: "posting" }
  | { kind: "profile"; label: string }
  | { kind: "unchecked"; note: string }
  | { kind: "none"; note: string };

export interface Sentence {
  id: string;
  text: string;
  cite: Citation;
}

export interface Paragraph {
  id: string;
  sentences: Sentence[];
}

export interface FormAnswer {
  id: string;
  question: string;
  answer: string;
  cite: Citation;
}

export interface Application {
  id: string;
  jobId: string;
  status: AppStatus;
  method: SendMethod | "manual";
  draftedAt: string;
  writer?: "claude" | "resume" | "sample";
  greeting: string;
  paragraphs: Paragraph[];
  signoff: string;
  answers: FormAnswer[];
  approvedAt?: string;
  sentAt?: string;
  rejectReason?: string;
  /** The user submitted this one themselves, so it never counts toward the daily cap. */
  appliedByHand?: boolean;
}

export interface LogEntry {
  id: string;
  at: string;
  appId: string;
  kind: "sent" | "blocked" | "failed" | "cap";
  method: SendMethod;
  detail: string;
  approval: string;
  receipt: string;
}

export interface Profile {
  name: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  link: string;
  skills: string[];
  experience: {
    id: string;
    title: string;
    company: string;
    location: string;
    dates: string;
    lines: { ref: string; text: string }[];
  }[];
  education: { degree: string; school: string; dates: string; ref?: string; note?: string }[];
}

export interface Preferences {
  roles: string[];
  locations: string[];
  remote: boolean;
  salaryMin: number;
  sources: Record<Source, boolean>;
  dailyCap: number;
  provider: AiProvider;
  searchTime: string;
  lastSearchAt?: string;
}

export interface ResumeFile {
  name: string;
  size: number;
  uploadedAt: string;
  /** Whether the AI read this file into the profile. Missing on files uploaded before this was tracked. */
  status?: "reading" | "read" | "failed" | "unread";
  error?: string;
}

export interface Mailbox {
  connected: boolean;
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  fromName?: string;
  verifiedAt?: string;
}

/** What this ApplyPilot server has set up (GET /api/status). */
export interface ServerStatus {
  ai: { ready: boolean; model: string | null };
  search: Record<Source, boolean>;
  mailbox: Mailbox;
}
