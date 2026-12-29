/** Resume lines as citable sources, with permanent numbers and fingerprints. Pure functions. */
import { createHash } from "node:crypto";
import type { Profile } from "./types.js";

/** Every line a letter can cite, with its role and dates, exactly as the fact-checker sees it. */
export function resumeLines(profile: Profile | null) {
  if (!profile) return [];
  return [
    ...profile.experience.flatMap((e) => e.lines.map((l) => ({ ref: l.ref, text: `${l.text} (${e.title}, ${e.company}${e.dates ? `, ${e.dates}` : ""})` }))),
    ...profile.education.filter((e) => e.ref).map((e) => ({ ref: e.ref!, text: `${e.degree}, ${e.school}${e.dates ? `, ${e.dates}` : ""}${e.note ? `, ${e.note}` : ""}` })),
  ].filter((l) => l.ref && l.text);
}

/** Identifies what a resume line said when a sentence was checked against it. */
export const fingerprint = (text: string) => createHash("sha256").update(text.replace(/\s+/g, " ").trim()).digest("hex").slice(0, 32);

const refNumber = (ref: string) => {
  const m = /^R(\d{1,6})$/i.exec(ref);
  return m ? Number(m[1]) : 0;
};

/**
 * Gives every resume line a permanent number. A number that was ever used is never given to a
 * different new line, so "R5" in an old letter can't come to mean something else.
 *
 * `fromUpload`: the incoming numbers mean nothing (the AI just read a new PDF), so lines that are
 * word for word the same as before keep their number and every other line gets a new one.
 */
export function assignRefs(next: Profile, before: Profile | null, lineSeq: number, fromUpload = false) {
  const old = resumeLines(before);
  const known = new Set(old.map((l) => l.ref));
  const byText = new Map(old.map((l) => [fingerprint(l.text), l.ref]));
  const start = Math.max(1, lineSeq, ...old.map((l) => refNumber(l.ref)));
  let seq = start;
  const used = new Set<string>();

  const keep = (ref: string, fullText: string) => {
    const candidate = fromUpload ? byText.get(fingerprint(fullText)) : ref;
    if (!candidate || used.has(candidate)) return undefined;
    if (known.has(candidate)) return candidate;
    // A new line numbered by the client: fine if that number was never used before.
    const n = refNumber(candidate);
    return n > start && n <= start + 500 ? `R${n}` : undefined;
  };
  // First pass: numbers that stay. Second pass: new numbers above all of them.
  const plan = resumeLines(next).map((l) => ({ ref: l.ref, text: l.text }));
  const decided = plan.map((l) => {
    const ref = keep(l.ref, l.text);
    if (ref) {
      used.add(ref);
      seq = Math.max(seq, refNumber(ref));
    }
    return ref;
  });
  const queue = decided.map((ref) => ref ?? `R${++seq}`);

  let i = 0;
  const profile: Profile = {
    ...next,
    experience: next.experience.map((e) => ({ ...e, lines: e.lines.filter((l) => l.ref && l.text).map((l) => ({ ...l, ref: queue[i++] })) })),
    education: next.education.map((e) => (e.ref ? { ...e, ref: queue[i++] } : e)),
  };
  return { profile, lineSeq: seq };
}
