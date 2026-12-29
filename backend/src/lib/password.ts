import bcrypt from "bcryptjs";
import { z } from "zod";

const COST = 12;
/** The passwords attackers try first. */
const COMMON = new Set([
  "12345678", "123456789", "1234567890", "87654321", "123123123", "12341234", "password", "password1", "password12", "password123", "passw0rd",
  "p@ssw0rd", "qwerty12", "qwerty123", "qwertyui", "qwertyuiop", "1q2w3e4r", "asdfghjkl", "abcd1234", "abc12345", "abc123456", "iloveyou",
  "letmein123", "welcome1", "welcome123", "admin123", "admin1234", "admin12345", "india123", "football1", "monkey1234", "dragon1234",
]);

/** Password policy: 8–128 characters of any kind, except the most guessed ones and one character repeated. */
export const passwordSchema = z
  .string({ error: "Password is required." })
  .min(8, "Use at least 8 characters.")
  .max(128, "Use at most 128 characters.")
  .refine((p) => !COMMON.has(p.toLowerCase()) && !/^(.)\1+$/.test(p), "That password is too common. Try a different one.");

export const hashPassword = (p: string) => bcrypt.hash(p, COST);
export const verifyPassword = (p: string, hash: string) => bcrypt.compare(p, hash);

/** Compared against when the email doesn't exist, so response time doesn't reveal which emails have accounts. */
export const DUMMY_HASH = bcrypt.hashSync("timing-equaliser-not-a-real-password", COST);
