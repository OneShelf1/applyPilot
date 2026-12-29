/**
 * Text normalising and skill matching, shared by job scoring and the non-AI letter.
 * Pure functions: no database, no network.
 */

/** Spellings of the same thing, applied to normalised text (lower case, single spaces). Order matters. */
const ALIASES: [RegExp, string][] = [
  [/ (?:react\.js|reactjs|react js)(?= )/g, " react"],
  [/ (?:nodejs|node js)(?= )/g, " node.js"],
  [/ (?:expressjs|express js)(?= )/g, " express.js"],
  [/ (?:nextjs|next js)(?= )/g, " next.js"],
  [/ (?:vue\.js|vuejs|vue js)(?= )/g, " vue"],
  [/ (?:angular\.js|angularjs|angular js)(?= )/g, " angular"],
  [/ (?:postgres|postgre sql|postgre)(?= )/g, " postgresql"],
  [/ (?:mongo|mongo db)(?= )/g, " mongodb"],
  [/ (?:tailwindcss|tailwind css|tailwind)(?= )/g, " tailwind css"],
  [/ k8s(?= )/g, " kubernetes"],
  [/ amazon web services(?= )/g, " aws"],
  [/ (?:google cloud platform|google cloud)(?= )/g, " gcp"],
  [/ (?:c sharp|csharp)(?= )/g, " c#"],
  [/ (?:js|java script)(?= )/g, " javascript"],
  [/ type script(?= )/g, " typescript"],
  [/ html5(?= )/g, " html"],
  [/ css3(?= )/g, " css"],
  [/ rest(?:ful)? apis?(?= )/g, " rest api"],
];

/**
 * Lower-case words separated by single spaces, padded with a space at each end. Dots survive only
 * inside a name ("node.js"), so a sentence ending in "React." still matches "React".
 */
export function norm(s: string) {
  let t = ` ${s
    // "Express" is also an English word: only read it as the framework inside a list of tools.
    .replace(/(Node(?:\.?js)?\s*[,/&+]\s*(?:and\s+)?|Node(?:\.?js)?\s+(?:and|with)\s+)Express\b(?!\.?js)/gi, "$1Express.js")
    .replace(/\bExpress(?=\s*[,/]\s*(?:React|Node|Mongo|Angular|Vue|Next|Postgres))/g, "Express.js")
    .replace(/(^|[^a-z0-9])\.net\b/gi, "$1dotnet")
    .toLowerCase()
    .replace(/front[\s-]+end/g, "frontend")
    .replace(/back[\s-]+end/g, "backend")
    .replace(/full[\s-]+stack/g, "fullstack")
    .replace(/[^\p{L}\p{N}+#.]+/gu, " ")
    .replace(/\.(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])\./gu, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
  for (const [from, to] of ALIASES) t = t.replace(from, to);
  return t;
}

/** Words that are only clearly a skill when they stand alone in a skills list. */
const SKILL_ONLY: Record<string, string> = { node: "node.js", express: "express.js" };

/** Skill name as it'd appear in a posting: "Accessibility (WCAG)" → ["accessibility", "wcag"]. */
export const skillTerms = (skill: string) =>
  [skill.replace(/\(.*?\)/g, ""), ...[...skill.matchAll(/\((.*?)\)/g)].map((m) => m[1])]
    .map((s) => norm(s).trim())
    .filter(Boolean)
    .map((s) => SKILL_ONLY[s] ?? s);

export const mentions = (normalised: string, term: string) => normalised.includes(` ${term} `);

// Tech names that are never ordinary English words ("Go", "Swift", "Spring" and "Spark" are left out:
// "go to market" or "spring launch" would show up as false gaps).
const TECH = ["React", "Vue", "Angular", "Svelte", "TypeScript", "JavaScript", "Node.js", "Express.js", "Python", "Golang", "Java", "Kotlin", "Ruby", "Rails", "PHP", "C#", ".NET", "Rust", "Scala", "SQL", "PostgreSQL", "MySQL", "MongoDB", "Redis", "GraphQL", "Kafka", "Docker", "Kubernetes", "Terraform", "AWS", "GCP", "Azure", "Storybook", "Next.js", "Tailwind CSS", "Figma", "Airflow", "Django", "Flask"];

export interface Scorable {
  title: string;
  company: string;
  text: string;
  requirements: string[];
}

/** Below this many characters, a posting that names none of your skills says too little to judge. */
const ENOUGH_TEXT = 800;

/** Fit score for one posting. `fits` says why the job is listed; it starts the reason. `score` is undefined when there isn't enough to go on. */
export function scorePosting(p: Scorable, fits: string, skills: string[]) {
  const text = norm(`${p.title}\n${p.text}`);
  // A posting always names its own company: "Figma" at Figma isn't a skill match (or a gap).
  const company = norm(p.company).trim();
  const isCompany = (t: string) => t === company || company.split(" ").includes(t);
  const matched = skills.filter((s) => skillTerms(s).some((t) => !isCompany(t) && mentions(text, t)));
  const mine = new Set(skills.flatMap(skillTerms));
  const gaps = TECH.filter((t) => {
    const n = norm(t).trim();
    return !mine.has(n) && !isCompany(n) && mentions(text, n);
  }).slice(0, 4);
  const requirements = p.requirements.map((r) => {
    const n = norm(r);
    return { text: r, matched: skills.some((s) => skillTerms(s).some((t) => mentions(n, t))) };
  });
  const base = { matched: matched.slice(0, 8), gaps, requirements };

  if (!skills.length) return { ...base, score: undefined, reason: `${fits}. Add skills to your profile to get a fit score.` };
  if (!matched.length && requirements.length < 2 && p.text.length < ENOUGH_TEXT) {
    return { ...base, score: undefined, reason: `${fits}, but the listing is too short to score. Open the original posting to judge the fit.` };
  }
  const reqFrac = requirements.length >= 2 ? requirements.filter((r) => r.matched).length / requirements.length : null;
  const skillFrac = Math.min(1, matched.length / 5);
  const frac = reqFrac === null ? skillFrac : 0.5 * reqFrac + 0.5 * skillFrac;
  const score = Math.max(0, Math.min(100, Math.round(45 + 50 * frac - 3 * gaps.length)));
  const reason = matched.length
    ? `${fits}. Matches ${matched.length} of your skills (${matched.slice(0, 4).join(", ")})${gaps.length ? `; not on your resume: ${gaps.join(", ")}` : ""}.`
    : `${fits}, but the posting names none of your listed skills.`;
  return { ...base, score, reason };
}
