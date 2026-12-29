/**
 * Builds a draft application for one job.
 *
 * With AI (GEMINI_API_KEY set and the user's provider = "claude", the stored id for "AI on", kept so saved data stays valid):
 *   1. Gemini writes the letter, labelling every sentence with the resume line (or the posting) it uses.
 *   2. The server checks each cited resume line actually exists on this user's resume.
 *   3. A second, independent Gemini pass checks every sentence against the exact text it cites.
 *   Anything unproven is marked "no source", and the approval gate then blocks sending until the
 *   user removes or fixes it.
 *
 * Without AI (or if the AI call fails): a plain letter from the resume lines that best match the
 * posting. Only linking words are added, and the user is told to rewrite it.
 */
import type { Types } from "mongoose";
import { aiReady, factCheck, writeLetter, type CheckItem } from "../lib/ai.js";
import { HttpError } from "../lib/errors.js";
import { fingerprint, resumeLines } from "../shared/resume.js";
import { mentions, norm, skillTerms } from "../shared/skills.js";
import type { Profile } from "../shared/types.js";

type Cite = { kind: "resume"; ref: string; src?: string } | { kind: "posting" } | { kind: "none"; note: string };
interface Sentence { id: string; text: string; cite: Cite }
interface DraftFields { greeting: string; paragraphs: { id: string; sentences: Sentence[] }[]; signoff: string }

interface JobLike {
  _id: Types.ObjectId;
  title: string;
  company: string;
  about?: string | null;
  reason?: string | null;
  requirements?: { text?: string | null }[] | null;
}

/* ---------- The letter without AI ---------- */

// Past-tense and present verbs resume bullets start with, beyond regular "-ed" ones.
const VERBS = new Set("built led lead ran run wrote write made grew grow cut won drove drive took set shipped brought taught oversaw began kept spoke sold held gave spent build create design develop manage maintain implement own support work write test deploy integrate improve optimize optimise collaborate coordinate analyze analyse automate deliver handle monitor mentor".split(" "));
const NOT_VERBS = new Set(["advanced", "detailed", "distributed", "embedded", "skilled", "experienced", "certified", "related", "speed", "based", "red", "need"]);
const STOP = new Set("the and for with you your our are will have has this that from into who all can using use used work working team teams role job experience years year strong ability skills knowledge including other their they able well new more across within about plus must what how when".split(" "));

const words = (s: string) => new Set(norm(s).trim().split(" ").filter((w) => w.length > 2 && !STOP.has(w)));

/** "Rebuilt the editor." at Fieldnote → "At Fieldnote, I rebuilt the editor." Only the wrapping words are added. */
export function asSentence(text: string, company: string, continues: boolean) {
  const line = text.trim().replace(/^[•\-–*]\s*/, "").replace(/[\s.;,]+$/, "");
  const first = /^[A-Za-z]+/.exec(line)?.[0] ?? "";
  const lower = first.toLowerCase();
  const isVerb = first !== first.toUpperCase() && !NOT_VERBS.has(lower) && (VERBS.has(lower) || /[a-z]{2}ed$/.test(lower) || /^re(built|wrote|made)$/.test(lower));
  if (isVerb) {
    const did = lower + line.slice(first.length);
    return continues ? `I also ${did}.` : company ? `At ${company}, I ${did}.` : `I ${did}.`;
  }
  return continues ? `My work there also covered: ${line}.` : `My work${company ? ` at ${company}` : ""} covered: ${line}.`;
}

function plainDraft(job: JobLike, profile: Profile): DraftFields {
  const sources = new Map(resumeLines(profile).map((l) => [l.ref, fingerprint(l.text)]));
  const posting = [job.title, job.about ?? "", ...(job.requirements ?? []).map((r) => r.text ?? "")].join("\n");
  const postingNorm = norm(posting);
  const wanted = words(posting);
  const asked = profile.skills.flatMap(skillTerms).filter((t) => mentions(postingNorm, t));
  const lines = profile.experience
    .flatMap((e, role) => e.lines.map((l) => ({ ...l, company: e.company, role, title: e.title })))
    .filter((l) => l.ref && l.text)
    .map((l, order) => {
      const n = norm(l.text);
      const shared = [...words(l.text)].filter((w) => wanted.has(w)).length;
      // Skills the posting asks for count most, then shared words; recent roles win ties.
      return { ...l, order, fit: 3 * asked.filter((t) => mentions(n, t)).length + shared + (asked.length ? 0 : 0.5 / (1 + l.role)) };
    });
  const ranked = [...lines].sort((a, b) => b.fit - a.fit || a.order - b.order);
  const relevant = ranked.filter((l) => l.fit >= 1).slice(0, 3);
  const chosen = (relevant.length ? relevant : ranked.slice(0, 2)).sort((a, b) => a.order - b.order);

  return {
    greeting: `Dear ${job.company} hiring team,`,
    paragraphs: [
      { id: "p1", sentences: [{ id: "s1", text: `I'm applying for the ${job.title} role.`, cite: { kind: "posting" } }] },
      {
        id: "p2",
        sentences: chosen.map((l, i) => ({
          id: `s${i + 2}`,
          text: asSentence(l.text, l.company, i > 0 && chosen[i - 1].role === l.role),
          cite: { kind: "resume", ref: l.ref, src: sources.get(l.ref) },
        })),
      },
      { id: "p3", sentences: [{ id: `s${chosen.length + 2}`, text: "I'd welcome the chance to talk about the role.", cite: { kind: "posting" } }] },
    ],
    signoff: `Thank you for your time,\n${profile.name}`,
  };
}

async function aiDraft(job: JobLike, profile: Profile): Promise<DraftFields> {
  const lines = resumeLines(profile);
  const requirements = (job.requirements ?? []).map((r) => r.text ?? "").filter(Boolean);
  const about = job.about || job.reason || "";
  const letter = await writeLetter({ name: profile.name, lines, job: { title: job.title, company: job.company, about, requirements } });

  const byRef = new Map(lines.map((l) => [l.ref.toUpperCase(), l]));
  const postingText = [`${job.title} at ${job.company}`, about, ...requirements].filter(Boolean).join("\n");
  let n = 0;
  const paragraphs = letter.paragraphs
    .filter((p) => p.sentences.length)
    .map((p, pi) => ({
      id: `p${pi + 1}`,
      sentences: p.sentences.map((s): Sentence => {
        const id = `s${++n}`;
        const text = s.text.trim().slice(0, 2000);
        if (s.kind === "resume") {
          const line = byRef.get(s.ref.trim().toUpperCase());
          return line ? { id, text, cite: { kind: "resume", ref: line.ref, src: fingerprint(line.text) } } : { id, text, cite: { kind: "none", note: `Cites ${s.ref || "a resume line"}, which isn't on your resume.` } };
        }
        if (s.kind === "posting") return { id, text, cite: { kind: "posting" } };
        return { id, text, cite: { kind: "none", note: "The writer couldn't trace this to your resume or the posting." } };
      }),
    }));

  // Independent fact-check of everything that claims a source. Sentences the writer gave no source
  // are checked against the posting, so "I'm applying for..." or a thank-you isn't flagged for nothing.
  const unlabelled = new Set(letter.paragraphs.flatMap((p) => p.sentences).flatMap((s, i) => (s.kind === "none" ? [`s${i + 1}`] : [])));
  const items: CheckItem[] = paragraphs.flatMap((p) =>
    p.sentences.flatMap((s) =>
      s.cite.kind === "resume" ? [{ id: s.id, text: s.text, source: byRef.get(s.cite.ref.toUpperCase())!.text }] : s.cite.kind === "posting" || unlabelled.has(s.id) ? [{ id: s.id, text: s.text, source: postingText }] : [],
    ),
  );
  const verdicts = await factCheck(items);
  for (const p of paragraphs) {
    for (const s of p.sentences) {
      const v = verdicts.get(s.id);
      if (v?.supported && unlabelled.has(s.id)) s.cite = { kind: "posting" };
      else if (v && !v.supported) s.cite = { kind: "none", note: v.note || "The fact-checker couldn't match this to the line it cites." };
    }
  }
  return { greeting: letter.greeting || `Dear ${job.company} hiring team,`, paragraphs, signoff: letter.signoff || `Thank you for your time,\n${profile.name}` };
}

const REWRITE = "This is a basic letter made from your closest resume lines. Rewrite it in your own words before you approve it.";

/**
 * Returns the draft fields, which path wrote them, and a note for the user when AI wasn't used.
 * With `noFallback`, an AI failure is thrown instead: a rewrite must not swap a good letter for a basic one.
 */
export async function buildDraft(job: JobLike, profile: Profile | null, provider: string, opts: { noFallback?: boolean } = {}) {
  const hasLines = (profile?.experience ?? []).some((e) => e.lines.some((l) => l.ref && l.text));
  if (!hasLines || !profile) throw new HttpError(400, "bad_request", "Add your experience to your profile first. Drafts only use lines from your resume.");
  const plain = (why: string) => ({ fields: plainDraft(job, profile), writer: "resume" as const, notice: `${why} ${REWRITE}` });
  if (provider !== "claude") return plain(provider === "off" ? "AI is off in your preferences." : "Local AI isn't available yet.");
  if (!aiReady()) return plain("AI isn't set up on this server.");
  try {
    const fields = await aiDraft(job, profile);
    if (!fields.paragraphs.length) throw new HttpError(502, "ai_bad_output", "The AI returned an empty letter.");
    return { fields, writer: "claude" as const, notice: undefined };
  } catch (e) {
    if (opts.noFallback) throw e;
    return plain(e instanceof HttpError ? e.message : "The AI service had a problem.");
  }
}
