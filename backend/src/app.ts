import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { env, isProd } from "./config/env.js";
import { HttpError } from "./lib/errors.js";
import { apiLimiter } from "./middleware/rate-limit.js";
import { authRouter } from "./routes/auth.js";
import { cronRouter } from "./routes/cron.js";
import { dataRouter } from "./routes/data.js";
import { featuresRouter } from "./routes/features.js";
import { oauthRouter } from "./routes/oauth.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1); // behind one proxy (Vercel/Render/Nginx) so req.ip and rate limits are right
  app.set("query parser", "simple"); // no nested objects from ?a[b]=c

  app.use(helmet());
  app.use(
    cors({
      origin: env.CLIENT_URL,
      credentials: true, // the refresh cookie
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["Content-Type", "Authorization", "X-File-Name"],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: "100kb", strict: true }));
  app.use(cookieParser());
  app.use("/api", apiLimiter);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, db: mongoose.connection.readyState === 1 ? "up" : "down" });
  });
  app.use("/api/auth", authRouter);
  app.use("/api/auth", oauthRouter);
  app.use("/api/cron", cronRouter); // before the routers below, which need a signed-in user
  app.use("/api", featuresRouter);
  app.use("/api", dataRouter);

  app.use("/api", (_req, _res, next) => next(new HttpError(404, "not_found", "No such endpoint.")));

  // One error shape for the client: { error: { code, message, details? } }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } });
    }
    const e = err as { type?: string; status?: number; code?: number; name?: string; message?: string };
    if (e?.type === "entity.parse.failed") return res.status(400).json({ error: { code: "bad_json", message: "The request body isn't valid JSON." } });
    if (e?.type === "entity.too.large") return res.status(413).json({ error: { code: "too_large", message: "That's too large. Resume PDFs can be up to 4 MB." } });
    if (e?.code === 11000) return res.status(409).json({ error: { code: "duplicate", message: "That already exists." } });
    if (e?.name === "CastError" || e?.name === "ValidationError") return res.status(400).json({ error: { code: "bad_request", message: "Invalid input." } });
    console.error(err);
    res.status(500).json({ error: { code: "server_error", message: isProd ? "Something went wrong. Please try again." : String(e?.message ?? err) } });
  });

  return app;
}
