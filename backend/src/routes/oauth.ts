/**
 * Sign in with Google and LinkedIn (OpenID Connect, authorization-code flow).
 *
 *   GET /api/auth/google            → redirects to Google
 *   GET /api/auth/google/callback   → verifies, signs in, redirects to CLIENT_URL/auth/callback
 *   (same for /linkedin)
 *
 * Protections: a signed, short-lived "state" cookie binds the callback to the browser that
 * started the flow (CSRF), a nonce binds the ID token to this request (replay), and Google
 * also uses PKCE. ID tokens are verified against the provider's published keys. Only
 * provider-verified emails are accepted. Tokens are never put in URLs: the session arrives
 * as the httpOnly refresh cookie, and the app exchanges it via /api/auth/refresh.
 */
import { Router, type Request, type Response } from "express";
import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";
import { createHash } from "node:crypto";
import { env, isProd, oauthEnabled } from "../config/env.js";
import { randomToken } from "../lib/crypto.js";
import { normalizeEmail } from "../lib/email.js";
import { startSession } from "../lib/tokens.js";
import { authLimiter } from "../middleware/rate-limit.js";
import { User, type UserDoc } from "../models/user.js";
import { setupNewUser } from "../services/new-user.js";

type Provider = "google" | "linkedin";

const cfg = {
  google: {
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    jwks: createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs")),
    issuers: ["https://accounts.google.com", "accounts.google.com"],
    scope: "openid email profile",
    pkce: true,
    clientId: () => env.GOOGLE_CLIENT_ID!,
    clientSecret: () => env.GOOGLE_CLIENT_SECRET!,
  },
  linkedin: {
    authUrl: "https://www.linkedin.com/oauth/v2/authorization",
    tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
    jwks: createRemoteJWKSet(new URL("https://www.linkedin.com/oauth/openid/jwks")),
    issuers: ["https://www.linkedin.com/oauth", "https://www.linkedin.com"],
    scope: "openid profile email",
    pkce: false, // LinkedIn web apps authenticate with the client secret
    clientId: () => env.LINKEDIN_CLIENT_ID!,
    clientSecret: () => env.LINKEDIN_CLIENT_SECRET!,
  },
} as const;

const STATE_COOKIE = "ap_oauth";
const stateKey = new TextEncoder().encode(env.JWT_REFRESH_SECRET + ":oauth-state");
const callbackUrl = (p: Provider) => `${env.SERVER_URL}/api/auth/${p}/callback`;
const back = (res: Response, status: "ok" | "error", reason?: string) =>
  res.redirect(303, `${env.CLIENT_URL}/auth/callback?status=${status}${reason ? `&reason=${encodeURIComponent(reason)}` : ""}`);

export const oauthRouter = Router();

for (const provider of ["google", "linkedin"] as const) {
  const c = cfg[provider];

  oauthRouter.get(`/${provider}`, authLimiter, async (_req, res) => {
    if (!oauthEnabled[provider]) return back(res, "error", "provider_not_configured");
    const state = randomToken(24);
    const nonce = randomToken(24);
    const verifier = randomToken(48);

    const signed = await new SignJWT({ state, nonce, verifier, provider })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m")
      .sign(stateKey);
    res.cookie(STATE_COOKIE, signed, { httpOnly: true, secure: isProd, sameSite: "lax", path: "/api/auth", maxAge: 10 * 60_000 });

    const url = new URL(c.authUrl);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: c.clientId(),
      redirect_uri: callbackUrl(provider),
      scope: c.scope,
      state,
      nonce,
      ...(c.pkce ? { code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" } : {}),
      ...(provider === "google" ? { prompt: "select_account" } : {}),
    }).toString();
    res.redirect(302, url.toString());
  });

  oauthRouter.get(`/${provider}/callback`, authLimiter, async (req: Request, res: Response) => {
    const cookie = req.cookies?.[STATE_COOKIE];
    res.clearCookie(STATE_COOKIE, { path: "/api/auth" });
    try {
      if (!oauthEnabled[provider]) return back(res, "error", "provider_not_configured");
      if (typeof req.query.error === "string") return back(res, "error", req.query.error === "access_denied" ? "cancelled" : "provider_error");

      const code = req.query.code;
      const state = req.query.state;
      if (typeof code !== "string" || typeof state !== "string" || typeof cookie !== "string") return back(res, "error", "invalid_state");

      const { payload: saved } = await jwtVerify(cookie, stateKey, { algorithms: ["HS256"] });
      if (saved.provider !== provider || saved.state !== state) return back(res, "error", "invalid_state");

      // Exchange the code for tokens (server-to-server, with the client secret).
      const tokenRes = await fetch(c.tokenUrl, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: callbackUrl(provider),
          client_id: c.clientId(),
          client_secret: c.clientSecret(),
          ...(c.pkce ? { code_verifier: String(saved.verifier) } : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!tokenRes.ok) return back(res, "error", "token_exchange_failed");
      const tokens = (await tokenRes.json()) as { id_token?: string };
      if (!tokens.id_token) return back(res, "error", "no_id_token");

      const { payload: id } = await jwtVerify(tokens.id_token, c.jwks, { issuer: [...c.issuers], audience: c.clientId() });
      if (id.nonce !== saved.nonce) return back(res, "error", "invalid_nonce");
      const verified = id.email_verified === true || id.email_verified === "true";
      if (typeof id.sub !== "string" || typeof id.email !== "string" || !verified) return back(res, "error", "email_not_verified");

      const user = await findOrCreateOAuthUser(provider, {
        sub: id.sub,
        email: normalizeEmail(id.email),
        name: typeof id.name === "string" ? id.name : [id.given_name, id.family_name].filter((x) => typeof x === "string").join(" "),
        picture: typeof id.picture === "string" ? id.picture : undefined,
      });
      user.lastLoginAt = new Date();
      await user.save();
      await startSession(req, res, user);
      back(res, "ok");
    } catch (e) {
      console.error(`[oauth:${provider}]`, (e as Error).message);
      back(res, "error", "sign_in_failed");
    }
  });
}

/**
 * 1. Known provider account → that user.
 * 2. Same (provider-verified) email as an existing account → link the provider to it. If that
 *    account had never confirmed its email, its password is dropped: whoever set it never proved
 *    they own the inbox, and the provider just did.
 * 3. Otherwise → new, already-verified account.
 */
async function findOrCreateOAuthUser(provider: Provider, p: { sub: string; email: string; name: string; picture?: string }): Promise<UserDoc> {
  const byProvider = await User.findOne({ providers: { $elemMatch: { provider, subject: p.sub } } });
  if (byProvider) return byProvider;

  const byEmail = await User.findOne({ email: p.email }).select("+passwordHash");
  if (byEmail) {
    if (!byEmail.emailVerified) byEmail.passwordHash = undefined;
    byEmail.emailVerified = true;
    byEmail.providers.push({ provider, subject: p.sub });
    if (!byEmail.name && p.name) byEmail.name = p.name;
    if (!byEmail.avatarUrl && p.picture) byEmail.avatarUrl = p.picture;
    await byEmail.save();
    return byEmail;
  }

  const user = await User.create({
    email: p.email,
    emailVerified: true,
    name: p.name.slice(0, 100),
    avatarUrl: p.picture,
    providers: [{ provider, subject: p.sub }],
  });
  await setupNewUser(user);
  return user;
}
