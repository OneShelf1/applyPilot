/**
 * JWT authentication.
 *
 *  - Access token: short-lived (15 min) HS256 JWT, sent as "Authorization: Bearer ...". The
 *    frontend keeps it in memory only, never in localStorage, so injected scripts can't read it.
 *  - Refresh token: 7-day HS256 JWT signed with a different secret, kept in an httpOnly,
 *    SameSite cookie scoped to /api/auth. Each use rotates it; reuse of an old one revokes the
 *    whole session family. Only its SHA-256 hash is stored.
 */
import type { Request, Response } from "express";
import { SignJWT, jwtVerify, errors as joseErrors } from "jose";
import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { env, isProd } from "../config/env.js";
import { Session } from "../models/tokens.js";
import type { UserDoc } from "../models/user.js";
import { sha256 } from "./crypto.js";
import { unauthorized } from "./errors.js";

const ISSUER = "applypilot-api";
const AUDIENCE = "applypilot-web";
const accessKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const refreshKey = new TextEncoder().encode(env.JWT_REFRESH_SECRET);

export const REFRESH_COOKIE = "ap_rt";
const refreshMs = env.REFRESH_TOKEN_TTL_DAYS * 86_400_000;
const RACE_GRACE_MS = 10_000;

export interface AccessClaims {
  sub: string;
  ver: number;
}

export async function signAccessToken(user: Pick<UserDoc, "_id" | "tokenVersion">) {
  return new SignJWT({ ver: user.tokenVersion, typ: "access" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(String(user._id))
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setJti(randomUUID())
    .setExpirationTime(env.ACCESS_TOKEN_TTL)
    .sign(accessKey);
}

export async function verifyAccessToken(token: string): Promise<AccessClaims> {
  try {
    const { payload } = await jwtVerify(token, accessKey, { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] });
    if (payload.typ !== "access" || typeof payload.sub !== "string" || typeof payload.ver !== "number") throw unauthorized();
    return { sub: payload.sub, ver: payload.ver };
  } catch (e) {
    if (e instanceof joseErrors.JWTExpired) throw unauthorized("Your session expired.", "token_expired");
    throw unauthorized("Invalid token.", "invalid_token");
  }
}

async function signRefreshToken(userId: string, family: string, jti: string) {
  return new SignJWT({ fam: family, typ: "refresh" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setJti(jti)
    .setExpirationTime(Math.floor((Date.now() + refreshMs) / 1000))
    .sign(refreshKey);
}

function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax", // "lax" so the cookie set during the Google/LinkedIn redirect is kept
    path: "/api/auth",
    maxAge: refreshMs,
  });
}

export function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure: isProd, sameSite: "lax", path: "/api/auth" });
}

/** Starts a new session (new family): used after login, sign-up verification and OAuth. */
export async function startSession(req: Request, res: Response, user: UserDoc) {
  const family = randomUUID();
  await issueRefresh(req, res, String(user._id), family);
  return signAccessToken(user);
}

async function issueRefresh(req: Request, res: Response, userId: string, family: string) {
  const jti = randomUUID();
  const token = await signRefreshToken(userId, family, jti);
  await Session.create({
    userId: new Types.ObjectId(userId),
    family,
    tokenHash: sha256(jti),
    expiresAt: new Date(Date.now() + refreshMs),
    userAgent: req.get("user-agent")?.slice(0, 512),
    ip: req.ip,
  });
  setRefreshCookie(res, token);
}

/** Validates the refresh cookie, rotates it and returns the user id. Detects token reuse. */
export async function rotateRefresh(req: Request, res: Response): Promise<string> {
  const raw = req.cookies?.[REFRESH_COOKIE];
  if (typeof raw !== "string" || !raw) throw unauthorized("Please sign in.", "no_session");

  let sub: string, fam: string, jti: string;
  try {
    const { payload } = await jwtVerify(raw, refreshKey, { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] });
    if (payload.typ !== "refresh" || !payload.sub || typeof payload.fam !== "string" || !payload.jti) throw new Error();
    ({ sub, fam, jti } = { sub: payload.sub, fam: payload.fam, jti: payload.jti });
  } catch {
    clearRefreshCookie(res);
    throw unauthorized("Your session expired. Please sign in again.", "session_expired");
  }

  // Atomically claim this token, so two parallel refreshes can't both succeed.
  const session = await Session.findOneAndUpdate(
    { tokenHash: sha256(jti), usedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
  );
  if (!session) {
    // Two tabs of the same browser refreshing at once: the other one won a few seconds ago. Not an
    // attack; the browser already holds the new cookie, so the client just retries. (No token is
    // issued here.) The same token from a different browser or IP is treated as theft below.
    const prior = await Session.findOne({ tokenHash: sha256(jti) });
    const sameBrowser = prior?.userAgent === req.get("user-agent")?.slice(0, 512) && prior?.ip === req.ip;
    if (prior?.usedAt && !prior.revokedAt && sameBrowser && Date.now() - prior.usedAt.getTime() < RACE_GRACE_MS) {
      throw unauthorized("Session refresh in progress, retry.", "refresh_race");
    }
    // Valid signature but already used or revoked: someone replayed a stolen token. Kill the family.
    await Session.updateMany({ family: fam, revokedAt: null }, { $set: { revokedAt: new Date() } });
    clearRefreshCookie(res);
    throw unauthorized("Your session was signed out for safety. Please sign in again.", "session_revoked");
  }

  await issueRefresh(req, res, sub, fam);
  return sub;
}

/** Revokes the session family of the current refresh cookie (sign out on this device). */
export async function revokeCurrent(req: Request, res: Response) {
  const raw = req.cookies?.[REFRESH_COOKIE];
  clearRefreshCookie(res);
  if (typeof raw !== "string") return;
  try {
    const { payload } = await jwtVerify(raw, refreshKey, { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] });
    if (typeof payload.fam === "string") await Session.updateMany({ family: payload.fam, revokedAt: null }, { $set: { revokedAt: new Date() } });
  } catch {
    /* already invalid: nothing to revoke */
  }
}

export const revokeAllSessions = (userId: string | Types.ObjectId) =>
  Session.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
