/**
 * Environment, validated once at startup. The server refuses to boot with weak or missing
 * secrets rather than running insecurely.
 */
import "dotenv/config";
import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const secret = (name: string) =>
  z.string({ error: `${name} is required` }).min(32, `${name} must be at least 32 characters. Generate one with crypto.randomBytes(48).`);

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    CLIENT_URL: z.url().default("http://localhost:5173"),
    SERVER_URL: z.url().default("http://localhost:4000"),
    MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),

    JWT_ACCESS_SECRET: secret("JWT_ACCESS_SECRET"),
    JWT_REFRESH_SECRET: secret("JWT_REFRESH_SECRET"),
    ACCESS_TOKEN_TTL: z.string().default("15m"),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    DATA_ENCRYPTION_KEY: z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, "DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded"),

    EMAIL_MX_CHECK: bool,
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().default(587),
    SMTP_SECURE: bool,
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    MAIL_FROM: z.string().default("ApplyPilot <no-reply@localhost>"),

    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    LINKEDIN_CLIENT_ID: z.string().optional(),
    LINKEDIN_CLIENT_SECRET: z.string().optional(),

    SEED_DEMO_DATA: bool,

    // Lets the host's scheduler call /api/cron/daily. Only needed on Vercel.
    CRON_SECRET: z.string().min(16, "CRON_SECRET must be at least 16 characters").optional(),

    // AI (resume parsing, cover letters, fact-check). Optional: without a key the app works without AI.
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL: z.string().default("gemini-3.8-flash"),
    // Tried once when GEMINI_MODEL is overloaded, times out or errors. Empty = no fallback.
    GEMINI_FALLBACK_MODEL: z.string().default("gemini-3.5-flash-lite"),

    // Job search, India only. Each site is optional and skipped without its key.
    ADZUNA_APP_ID: z.string().optional(),
    ADZUNA_APP_KEY: z.string().optional(),
    JOOBLE_API_KEY: z.string().trim().optional(), // must be made on in.jooble.org
    APIFY_TOKEN: z.string().trim().optional(), // reads Naukri.com
  })
  .refine((e) => e.JWT_ACCESS_SECRET !== e.JWT_REFRESH_SECRET, {
    message: "JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different",
    path: ["JWT_REFRESH_SECRET"],
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:");
  for (const issue of parsed.error.issues) console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  console.error("Copy .env.example to .env and fill it in.");
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === "production";
export const isTest = env.NODE_ENV === "test";

export const adzunaEnabled = () => Boolean(env.ADZUNA_APP_ID && env.ADZUNA_APP_KEY);
export const joobleEnabled = () => Boolean(env.JOOBLE_API_KEY);
export const naukriEnabled = () => Boolean(env.APIFY_TOKEN);

export const oauthEnabled = {
  google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  linkedin: Boolean(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET),
};
