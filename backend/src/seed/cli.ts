/** Re-seed the sample data for one account:  npm run seed:demo -- you@example.com */
import { env } from "../config/env.js";
import { connectDb, disconnectDb } from "../db.js";
import { Application, Job, LogEntry } from "../models/app-data.js";
import { User } from "../models/user.js";
import { seedDemoData } from "../services/new-user.js";

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error("Usage: npm run seed:demo -- you@example.com");
  process.exit(1);
}
await connectDb(env.MONGODB_URI);
const user = await User.findOne({ email });
if (!user) {
  console.error(`No account for ${email}. Sign up first.`);
} else {
  // Demo accounts only: this replaces the account's profile, jobs and drafts.
  await Promise.all([Job.deleteMany({ userId: user._id }), Application.deleteMany({ userId: user._id }), LogEntry.deleteMany({ userId: user._id })]);
  const n = await seedDemoData(user._id, user);
  console.log(`Seeded ${n} sample jobs for ${email}.`);
}
await disconnectDb();
