import type { Application, Job, JobSource, LogEntry, Preferences, Source } from "./types";
import { isToday } from "./gate";

/** "9:20 AM" today, "Yesterday", "Monday" this week, then "12 Dec". */
export function dayLabel(iso: string) {
  if (isToday(iso)) return "Today";
  const d = new Date(iso);
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const days = Math.ceil((+midnight - +d) / 86_400_000);
  if (days === 1) return "Yesterday";
  if (days > 1 && days < 7) return d.toLocaleDateString([], { weekday: "long" });
  return d.toLocaleDateString([], { day: "numeric", month: "short", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}
export const timeOrDay = (iso: string) => (isToday(iso) ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : dayLabel(iso));

/** "Today, 7:00 AM" while today's search is still to come (or hasn't run yet), otherwise "Tomorrow, …". */
export function nextSearchLabel({ searchTime, lastSearchAt }: Preferences) {
  const m = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(searchTime);
  if (!m) return searchTime;
  const due = new Date();
  due.setHours((Number(m[1]) % 12) + (m[3] === "PM" ? 12 : 0), Number(m[2]), 0, 0);
  if (new Date() < due) return `Today, ${searchTime}`;
  return lastSearchAt && new Date(lastSearchAt) >= due ? `Tomorrow, ${searchTime}` : "Today, due now";
}

export const sourceName = (s: JobSource) => (s === "Manual" ? "Added by you" : s);
/** Where the user submits an application ApplyPilot can't email. */
export const formName = (s: JobSource) => (s === "Naukri" ? "Naukri.com" : "Employer's site");

/** The job sites that are both switched on and set up on this server. */
export const activeSources = (prefs: Preferences, search?: Record<Source, boolean>) => (["Naukri", "Adzuna", "Jooble"] as const).filter((s) => prefs.sources[s] && search?.[s]);

export const webLink = (url?: string) => (url && /^https?:\/\//i.test(url) ? url : undefined);

/** Best fit first; jobs without enough detail to score go last. */
export const byScore = (a: Job, b: Job) => (b.score ?? -1) - (a.score ?? -1);

/** Failed emails were logged as "blocked" before they had their own kind. */
export const logKind = (l: LogEntry): LogEntry["kind"] => (l.kind === "blocked" && l.receipt === "Nothing was sent" ? "failed" : l.kind);

/** Applications handed back to the user, each counted once however many times it was logged. */
export const handedBack = (log: LogEntry[], apps: Application[]) =>
  new Set([...log.filter((l) => logKind(l) === "blocked").map((l) => l.appId), ...apps.filter((a) => a.status === "manual").map((a) => a.id)]).size;
