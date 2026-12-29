/**
 * Strong email validation, used at sign-up and wherever an address is accepted.
 *
 *  1. Syntax: a strict RFC-5321-sized pattern (no quoted local parts, no IP literals, real TLD).
 *  2. Normalisation: trimmed and lower-cased, so "Maya@Example.com" can't create a second account.
 *  3. Disposable domains: 120k+ throwaway providers are refused (mailinator, 10minutemail, ...).
 *  4. Deliverability: the domain must publish MX records (or an A record fallback, per RFC 5321).
 *  5. Ownership: accounts stay unverified until the user clicks the emailed link (see routes/auth).
 */
import { promises as dns } from "node:dns";
import { createRequire } from "node:module";
import { z } from "zod";
import { env, isTest } from "../config/env.js";

const require = createRequire(import.meta.url);
const disposable = new Set<string>(require("disposable-email-domains") as string[]);

// Local part: dot-atom letters/digits and . _ % + - ; no leading/trailing/double dots.
// Domain: labels of 1–63 chars, no leading/trailing hyphen, TLD of 2+ letters.
const EMAIL_RE =
  /^(?!\.)(?!.*\.\.)[a-z0-9._%+-]{1,64}(?<!\.)@(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const normalizeEmail = (raw: string) => raw.trim().toLowerCase();

/** Zod schema for the syntax and disposable checks (synchronous). */
export const emailSchema = z
  .string({ error: "Email is required." })
  .trim()
  .toLowerCase()
  .max(254, "Email is too long.")
  .refine((v) => EMAIL_RE.test(v), "Enter a valid email address, like name@example.com.")
  .refine((v) => !isDisposable(v), "Disposable email addresses aren't allowed. Use an address you'll keep.");

export function isDisposable(email: string) {
  const domain = email.split("@")[1] ?? "";
  // Block the domain and any parent domain on the list (e.g. x.mailinator.com).
  const parts = domain.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    if (disposable.has(parts.slice(i).join("."))) return true;
  }
  return false;
}

const mxCache = new Map<string, { ok: boolean; at: number }>();

/** True if the domain can receive mail. Cached for an hour; DNS failures other than "no such domain" are allowed through. */
export async function domainAcceptsMail(email: string): Promise<boolean> {
  if (!env.EMAIL_MX_CHECK || isTest) return true;
  const domain = email.split("@")[1];
  const hit = mxCache.get(domain);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.ok;

  let ok: boolean;
  try {
    const mx = await dns.resolveMx(domain);
    // A "null MX" (RFC 7505) means the domain explicitly accepts no mail.
    ok = mx.some((r) => r.exchange && r.exchange !== ".");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOTFOUND" || code === "ENODATA") {
      // No MX: RFC 5321 falls back to the A record.
      ok = await dns.resolve4(domain).then((a) => a.length > 0, () => false);
    } else {
      ok = true; // resolver trouble (timeout, offline): don't punish the user for our DNS
    }
  }
  mxCache.set(domain, { ok, at: Date.now() });
  return ok;
}
