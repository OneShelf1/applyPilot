// Test environment. Set before anything imports config/env.ts.
process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://placeholder"; // replaced by the in-memory server
process.env.CLIENT_URL = "http://localhost:5173";
process.env.SERVER_URL = "http://localhost:4000";
process.env.JWT_ACCESS_SECRET = "test-access-secret-0123456789-abcdefghijklmnop";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-0123456789-abcdefghijklmno";
process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.GOOGLE_CLIENT_ID = "test-google-client";
process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";
process.env.SEED_DEMO_DATA = "true";
// Never use the real keys in .env: tests must not depend on, or spend, live services.
for (const k of ["GEMINI_API_KEY", "ADZUNA_APP_ID", "ADZUNA_APP_KEY", "JOOBLE_API_KEY", "APIFY_TOKEN", "SMTP_HOST", "SMTP_USER", "SMTP_PASS"]) process.env[k] = "";
process.env.EMAIL_MX_CHECK = "false";
