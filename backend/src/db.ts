import mongoose from "mongoose";

// NoSQL-injection defence: every request body/param/query passes a strict Zod schema first, so a
// "{ $gt: '' }" object can never reach a filter where a string is expected (see middleware/validate.ts).
mongoose.set("strictQuery", true);

export async function connectDb(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  await mongoose.connection.syncIndexes();
  return mongoose.connection;
}

export const disconnectDb = () => mongoose.disconnect();
