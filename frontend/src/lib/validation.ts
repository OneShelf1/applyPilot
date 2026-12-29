/**
 * Client-side checks that mirror the server's (backend/src/lib/email.ts, password.ts), so users
 * see problems while typing. The server re-checks everything; this is only for feedback.
 */
const EMAIL_RE =
  /^(?!\.)(?!.*\.\.)[a-z0-9._%+-]{1,64}(?<!\.)@(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

// A short list for instant feedback; the server checks 120,000+ disposable domains.
const DISPOSABLE = ["mailinator.com", "10minutemail.com", "guerrillamail.com", "tempmail.com", "temp-mail.org", "yopmail.com", "trashmail.com", "sharklasers.com", "getnada.com", "dispostable.com"];

const TYPOS: Record<string, string> = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.co": "gmail.com", "gamil.com": "gmail.com", "gnail.com": "gmail.com", "gmail.con": "gmail.com",
  "hotmial.com": "hotmail.com", "hotmail.co": "hotmail.com", "yaho.com": "yahoo.com", "yahoo.co": "yahoo.com", "outlok.com": "outlook.com", "outlook.co": "outlook.com", "iclod.com": "icloud.com",
};

export function emailError(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  if (!v) return "Email is required.";
  if (v.length > 254 || !EMAIL_RE.test(v)) return "Enter a valid email address, like name@example.com.";
  const domain = v.split("@")[1];
  if (DISPOSABLE.some((d) => domain === d || domain.endsWith("." + d))) return "Disposable email addresses aren't allowed. Use an address you'll keep.";
  return null;
}

/** "Did you mean maya@gmail.com?" for common domain typos. */
export function emailSuggestion(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  const [local, domain] = v.split("@");
  return domain && TYPOS[domain] ? `${local}@${TYPOS[domain]}` : null;
}

/** The server also refuses the most common passwords. */
export const passwordOk = (p: string) => p.length >= 8 && p.length <= 128;

/** 0–4 strength score for the meter. Only advice: anything `passwordOk` accepts can be used. */
export function passwordStrength(p: string) {
  if (!passwordOk(p)) return p ? 1 : 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  return Math.min(4, 2 + (p.length >= 12 ? 1 : 0) + (kinds >= 3 ? 1 : 0));
}

export function nameError(raw: string): string | null {
  const v = raw.trim();
  if (v.length < 2) return "Enter your name.";
  if (v.length > 100) return "Name is too long.";
  if (!/^[\p{L}\p{M}' .-]+$/u.test(v)) return "Use letters, spaces, apostrophes and hyphens only.";
  return null;
}
