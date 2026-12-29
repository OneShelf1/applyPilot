import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { forbidden, unauthorized } from "../lib/errors.js";
import { verifyAccessToken } from "../lib/tokens.js";
import { User, type UserDoc } from "../models/user.js";

declare module "express-serve-static-core" {
  interface Request {
    user?: UserDoc;
  }
}

/** Requires a valid, unexpired access token whose version matches the user's current one. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.get("authorization") ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) return next(unauthorized());
  const claims = await verifyAccessToken(token);
  const user = await User.findById(claims.sub);
  if (!user || user.tokenVersion !== claims.ver) return next(unauthorized("Your session ended. Please sign in again.", "session_revoked"));
  if (!user.emailVerified) return next(forbidden("Confirm your email first.", "email_not_verified"));
  req.user = user;
  next();
}

/**
 * CSRF guard for the cookie-authenticated endpoints (refresh, logout). Browsers always send
 * Origin on cross-site POSTs, so a request from another site is refused.
 */
export function requireSameOrigin(req: Request, _res: Response, next: NextFunction) {
  const origin = req.get("origin");
  const allowed = new Set([new URL(env.CLIENT_URL).origin, new URL(env.SERVER_URL).origin]);
  if (origin && !allowed.has(origin)) return next(forbidden("Request blocked.", "bad_origin"));
  next();
}
