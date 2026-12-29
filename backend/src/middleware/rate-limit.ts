import type { Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { isTest } from "../config/env.js";

const message = (msg: string) => ({ error: { code: "rate_limited", message: msg } });
const skip = () => isTest;

/** Everything under /api. */
export const apiLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 600, standardHeaders: "draft-8", legacyHeaders: false, skip, message: message("Too many requests. Try again in a few minutes.") });

/** Sign-up, login, password reset, email links: per IP. Strict, because these are what attackers hammer. */
export const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false, skip, message: message("Too many attempts. Wait 15 minutes and try again.") });

/**
 * Session refresh: runs on every page load and every 15 minutes per open tab, so it needs room.
 * It can't be brute-forced (the token is a signed 256-bit JWT), so this is only flood protection.
 */
export const refreshLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false, skip, message: message("Too many requests. Try again in a few minutes.") });

/** Login and email-sending endpoints: per target email, so one account can't be hammered from many IPs. */
export const perEmailLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip,
  keyGenerator: (req: Request) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    return email ? `email:${email}` : ipKeyGenerator(req.ip ?? "");
  },
  message: message("Too many attempts for this email. Try again in an hour."),
});
