import { Schema, Types, model } from "mongoose";

/**
 * Refresh-token sessions. Each sign-in starts a "family"; every refresh rotates to a new token in
 * the same family. If an already-used token is presented again, the token was stolen, and the
 * whole family is revoked (refresh-token reuse detection).
 */
const sessionSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: "User", required: true, index: true },
    family: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: Date,
    revokedAt: Date,
    userAgent: { type: String, maxlength: 512 },
    ip: { type: String, maxlength: 64 },
  },
  { timestamps: true },
);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // MongoDB deletes expired sessions
export const Session = model("Session", sessionSchema);

/** Single-use tokens for email verification and password reset, stored hashed. */
const oneTimeTokenSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: "User", required: true, index: true },
    purpose: { type: String, enum: ["verify_email", "reset_password"], required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);
oneTimeTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const OneTimeToken = model("OneTimeToken", oneTimeTokenSchema);
