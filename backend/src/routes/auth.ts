import { Router, type Request, type Response } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { env, oauthEnabled } from "../config/env.js";
import { randomToken, sha256 } from "../lib/crypto.js";
import { domainAcceptsMail, emailSchema } from "../lib/email.js";
import { badRequest, forbidden, HttpError, unauthorized } from "../lib/errors.js";
import { emails, sendMail } from "../lib/mailer.js";
import { DUMMY_HASH, hashPassword, passwordSchema, verifyPassword } from "../lib/password.js";
import { revokeAllSessions, revokeCurrent, rotateRefresh, signAccessToken, startSession } from "../lib/tokens.js";
import { requireAuth, requireSameOrigin } from "../middleware/auth.js";
import { authLimiter, perEmailLimiter, refreshLimiter } from "../middleware/rate-limit.js";
import { validate } from "../middleware/validate.js";
import { OneTimeToken } from "../models/tokens.js";
import { User, type UserDoc } from "../models/user.js";
import { setupNewUser } from "../services/new-user.js";

export const authRouter = Router();

const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;
const VERIFY_TTL = 24 * 3_600_000;
const RESET_TTL = 3_600_000;

const nameSchema = z
  .string({ error: "Name is required." })
  .trim()
  .min(2, "Enter your name.")
  .max(100, "Name is too long.")
  .regex(/^[\p{L}\p{M}' .-]+$/u, "Use letters, spaces, apostrophes and hyphens only.");
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "This link is invalid.");

const genericSent = { message: "If that email can be used, we've sent a link to it. Check your inbox." };

async function createOneTimeToken(userId: Types.ObjectId, purpose: "verify_email" | "reset_password", ttl: number) {
  await OneTimeToken.deleteMany({ userId, purpose }); // only the newest link works
  const token = randomToken();
  await OneTimeToken.create({ userId, purpose, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ttl) });
  return token;
}

async function consumeOneTimeToken(token: string, purpose: "verify_email" | "reset_password") {
  const doc = await OneTimeToken.findOneAndDelete({ tokenHash: sha256(token), purpose, expiresAt: { $gt: new Date() } });
  if (!doc) throw new HttpError(400, "invalid_link", "This link is invalid or has expired. Request a new one.");
  return doc.userId;
}

async function sendVerification(user: UserDoc) {
  const token = await createOneTimeToken(user._id, "verify_email", VERIFY_TTL);
  await sendMail(emails.verify(user.email, user.name, `${env.CLIENT_URL}/verify-email?token=${token}`));
}

async function signedIn(req: Request, res: Response, user: UserDoc, status = 200) {
  user.lastLoginAt = new Date();
  await user.save();
  const accessToken = await startSession(req, res, user);
  res.status(status).json({ accessToken, user });
}

/* ---------- Which sign-in methods are configured ---------- */
authRouter.get("/providers", (_req, res) => {
  res.json({ email: true, google: oauthEnabled.google, linkedin: oauthEnabled.linkedin });
});

/* ---------- Sign up with email ---------- */
authRouter.post(
  "/register",
  authLimiter,
  perEmailLimiter,
  validate({
    body: z
      .object({ name: nameSchema, email: emailSchema, password: passwordSchema, acceptTerms: z.literal(true, { error: "Please accept the terms." }) })
      .strict(),
  }),
  async (req, res) => {
    const { name, email, password } = req.body as { name: string; email: string; password: string };
    if (!(await domainAcceptsMail(email))) {
      throw badRequest("Please fix the highlighted fields.", { fields: { email: "That email domain can't receive mail. Check for typos." } });
    }

    const existing = await User.findOne({ email }).select("+passwordHash");
    if (existing?.emailVerified) {
      // Says so plainly, by choice: clearer for people than a neutral answer, though it shows that the email has an account.
      // The rate limits above keep anyone from checking long lists of emails this way.
      if (existing.passwordHash) throw new HttpError(409, "account_exists", "You already have an account with this email.");
      const via = existing.providers[0]?.provider === "linkedin" ? "LinkedIn" : "Google";
      throw new HttpError(409, "account_exists_oauth", `You already have an account with this email. Use the ${via} button to log in.`);
    }
    if (existing) {
      await sendVerification(existing); // signed up before but never confirmed: send a fresh link
      return res.status(202).json(genericSent);
    }

    const user = await User.create({ name, email, passwordHash: await hashPassword(password) });
    await setupNewUser(user);
    await sendVerification(user);
    res.status(202).json(genericSent);
  },
);

/* ---------- Confirm email (from the link) ---------- */
authRouter.post("/verify-email", authLimiter, validate({ body: z.object({ token: tokenSchema }).strict() }), async (req, res) => {
  const userId = await consumeOneTimeToken(req.body.token, "verify_email");
  const user = await User.findById(userId);
  if (!user) throw new HttpError(400, "invalid_link", "This link is invalid or has expired.");
  user.emailVerified = true;
  await signedIn(req, res, user);
});

authRouter.post("/resend-verification", authLimiter, perEmailLimiter, validate({ body: z.object({ email: emailSchema }).strict() }), async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  if (user && !user.emailVerified) await sendVerification(user);
  res.status(202).json(genericSent);
});

/* ---------- Log in with email ---------- */
authRouter.post(
  "/login",
  authLimiter,
  perEmailLimiter,
  validate({ body: z.object({ email: z.string().trim().toLowerCase().max(254), password: z.string().min(1, "Enter your password.").max(128) }).strict() }),
  async (req, res) => {
    const { email, password } = req.body as { email: string; password: string };
    const user = await User.findOne({ email }).select("+passwordHash +failedLogins +lockUntil");
    const invalid = unauthorized("Email or password is incorrect.", "invalid_credentials");

    if (user?.lockUntil && user.lockUntil > new Date()) {
      const mins = Math.ceil((user.lockUntil.getTime() - Date.now()) / 60_000);
      throw new HttpError(423, "account_locked", `Too many failed attempts. Try again in ${mins} minute${mins > 1 ? "s" : ""}, or reset your password.`);
    }

    // Always run bcrypt so response time doesn't reveal whether the email exists.
    const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) {
      if (user) {
        user.failedLogins = (user.failedLogins ?? 0) + 1;
        if (user.failedLogins >= MAX_FAILED) {
          user.lockUntil = new Date(Date.now() + LOCK_MS);
          user.failedLogins = 0;
        }
        await user.save();
      }
      if (user && !user.passwordHash && user.providers.length) {
        throw unauthorized(`This account uses ${user.providers.map((p) => (p.provider === "google" ? "Google" : "LinkedIn")).join(" or ")} to sign in.`, "use_provider");
      }
      throw invalid;
    }

    user.failedLogins = 0;
    user.lockUntil = undefined;
    if (!user.emailVerified) {
      await user.save();
      await sendVerification(user);
      throw forbidden("Confirm your email first. We've sent you a new link.", "email_not_verified");
    }
    await signedIn(req, res, user);
  },
);

/* ---------- Session ---------- */
authRouter.post("/refresh", refreshLimiter, requireSameOrigin, async (req, res) => {
  const userId = await rotateRefresh(req, res);
  const user = await User.findById(userId);
  if (!user || !user.emailVerified) throw unauthorized("Please sign in.", "no_session");
  res.json({ accessToken: await signAccessToken(user), user });
});

authRouter.post("/logout", requireSameOrigin, async (req, res) => {
  await revokeCurrent(req, res);
  res.status(204).end();
});

authRouter.post("/logout-all", requireAuth, async (req, res) => {
  const user = req.user!;
  user.tokenVersion += 1; // invalidates every access token immediately
  await user.save();
  await revokeAllSessions(user._id);
  await revokeCurrent(req, res);
  res.status(204).end();
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

/* ---------- Password reset ---------- */
authRouter.post("/forgot-password", authLimiter, perEmailLimiter, validate({ body: z.object({ email: emailSchema }).strict() }), async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  if (user) {
    const token = await createOneTimeToken(user._id, "reset_password", RESET_TTL);
    await sendMail(emails.reset(user.email, `${env.CLIENT_URL}/reset-password?token=${token}`));
  }
  res.status(202).json(genericSent);
});

authRouter.post(
  "/reset-password",
  authLimiter,
  validate({ body: z.object({ token: tokenSchema, password: passwordSchema }).strict() }),
  async (req, res) => {
    const userId = await consumeOneTimeToken(req.body.token, "reset_password");
    const user = await User.findById(userId).select("+passwordHash");
    if (!user) throw new HttpError(400, "invalid_link", "This link is invalid or has expired.");
    user.passwordHash = await hashPassword(req.body.password);
    user.emailVerified = true; // they proved they own the inbox
    user.tokenVersion += 1;
    user.set({ failedLogins: 0, lockUntil: undefined });
    await user.save();
    await revokeAllSessions(user._id); // sign out every other device
    await signedIn(req, res, user);
  },
);

authRouter.post(
  "/change-password",
  requireAuth,
  validate({ body: z.object({ currentPassword: z.string().max(128).optional(), newPassword: passwordSchema }).strict() }),
  async (req, res) => {
    const user = (await User.findById(req.user!._id).select("+passwordHash"))!;
    if (user.passwordHash) {
      if (!req.body.currentPassword || !(await verifyPassword(req.body.currentPassword, user.passwordHash))) {
        throw badRequest("Please fix the highlighted fields.", { fields: { currentPassword: "Current password is incorrect." } });
      }
    }
    user.passwordHash = await hashPassword(req.body.newPassword);
    user.tokenVersion += 1;
    await user.save();
    await revokeAllSessions(user._id);
    await signedIn(req, res, user); // fresh session on this device only
  },
);
