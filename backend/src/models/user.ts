import { Schema, model, type InferSchemaType, type HydratedDocument } from "mongoose";

const providerSchema = new Schema(
  {
    provider: { type: String, enum: ["google", "linkedin"], required: true },
    subject: { type: String, required: true }, // the provider's stable user id ("sub")
    linkedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    emailVerified: { type: Boolean, default: false },
    name: { type: String, trim: true, maxlength: 100, default: "" },
    avatarUrl: { type: String, maxlength: 2048 },
    /** Absent for accounts created only through Google/LinkedIn. */
    passwordHash: { type: String, select: false },
    /** Non-secret flag mirroring whether passwordHash is set (the hash itself is never selected by default). */
    passwordSet: { type: Boolean, default: false },
    providers: { type: [providerSchema], default: [] },
    /** Brute-force protection: lock after repeated failures. */
    failedLogins: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false },
    /** Bumped on password change / "sign out everywhere"; access tokens carry it and die with it. */
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: Date,
  },
  { timestamps: true },
);

userSchema.pre("save", function () {
  if (this.isModified("passwordHash")) this.passwordSet = Boolean(this.passwordHash);
});

userSchema.index({ "providers.provider": 1, "providers.subject": 1 }, { unique: true, sparse: true });

userSchema.set("toJSON", {
  transform: (_doc, ret: Record<string, unknown>) => {
    ret.id = String(ret._id);
    ret.hasPassword = Boolean(ret.passwordSet);
    delete ret.passwordSet;
    ret.providers = (ret.providers as { provider: string }[] | undefined)?.map((p) => p.provider) ?? [];
    delete ret._id;
    delete ret.__v;
    delete ret.passwordHash;
    delete ret.failedLogins;
    delete ret.lockUntil;
    delete ret.tokenVersion;
    return ret;
  },
});

export type UserFields = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<UserFields>;
export const User = model("User", userSchema);
