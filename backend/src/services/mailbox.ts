/**
 * The user's own mailbox. Applications are emailed from it, so recruiters hear from the person,
 * not from ApplyPilot. The SMTP password (usually an app password) is stored encrypted and is
 * never sent back to the browser.
 *
 * Safety:
 *  - Only standard mail ports, and the host must resolve to a public address (no reaching into
 *    the server's own network through a crafted "SMTP host").
 *  - Reserved example domains (example.com, *.example, *.test, ...) are never emailed: the sample
 *    data uses them, and a demo click must never reach a real inbox.
 */
import { promises as dns } from "node:dns";
import { isIP } from "node:net";
import nodemailer from "nodemailer";
import { Types } from "mongoose";
import { isTest } from "../config/env.js";
import { decrypt, decryptBuffer, encrypt } from "../lib/crypto.js";
import { badRequest } from "../lib/errors.js";
import { outbox } from "../lib/mailer.js";
import { MailAccount, Profile } from "../models/app-data.js";

export const ALLOWED_PORTS = [25, 465, 587, 2525];

export function isDemoAddress(email: string) {
  const domain = (email.split("@")[1] ?? "").toLowerCase();
  return /(^|\.)example\.(com|net|org)$/.test(domain) || /\.(example|test|invalid|localhost)$/.test(domain) || domain === "localhost";
}

function isPrivateIp(ip: string) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.");
}

async function assertPublicHost(host: string) {
  if (isTest) return;
  const addrs = isIP(host) ? [host] : await dns.lookup(host, { all: true }).then((r) => r.map((x) => x.address), () => []);
  if (!addrs.length) throw badRequest("Please fix the highlighted fields.", { fields: { host: "That SMTP server name doesn't resolve. Check for typos." } });
  if (addrs.some(isPrivateIp)) throw badRequest("Please fix the highlighted fields.", { fields: { host: "Use your email provider's public SMTP server." } });
}

export interface MailSettingsInput {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
}

const transportFor = (a: { host: string; port: number; secure: boolean; user: string; pass: string }) =>
  nodemailer.createTransport({
    host: a.host,
    port: a.port,
    secure: a.secure,
    requireTLS: !a.secure && a.port !== 25,
    auth: { user: a.user, pass: a.pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });

/** Checks the login with the provider before saving, so a typo shows up now, not at send time. */
export async function saveMailbox(userId: Types.ObjectId, input: MailSettingsInput) {
  await assertPublicHost(input.host);
  if (!isTest) {
    try {
      await transportFor(input).verify();
    } catch (e) {
      const msg = (e as { responseCode?: number; code?: string; message?: string });
      const why =
        msg.code === "EAUTH" || msg.responseCode === 535
          ? "The email or app password was rejected. For Gmail, use an App Password, not your normal password."
          : msg.code === "ETIMEDOUT" || msg.code === "ECONNECTION" || msg.code === "ESOCKET"
            ? "Couldn't connect to that server and port. Check the SMTP server and port (587 with TLS is usual)."
            : `The mail server said: ${String(msg.message ?? "unknown error").slice(0, 160)}`;
      throw badRequest(why);
    }
  }
  await MailAccount.findOneAndUpdate(
    { userId },
    { $set: { host: input.host, port: input.port, secure: input.secure, user: input.user, passEnc: encrypt(input.pass), fromName: input.fromName, verifiedAt: new Date() } },
    { upsert: true },
  );
  return publicMailbox(userId);
}

export async function publicMailbox(userId: Types.ObjectId) {
  const a = await MailAccount.findOne({ userId });
  return a ? { connected: true, host: a.host, port: a.port, secure: a.secure, user: a.user, fromName: a.fromName ?? "", verifiedAt: a.verifiedAt } : { connected: false };
}

export const disconnectMailbox = (userId: Types.ObjectId) => MailAccount.deleteOne({ userId });

async function openMailbox(userId: Types.ObjectId) {
  const a = await MailAccount.findOne({ userId }).select("+passEnc");
  if (!a) return null;
  return { from: a.fromName ? `"${a.fromName.replace(/"/g, "")}" <${a.user}>` : a.user, user: a.user, transport: transportFor({ host: a.host, port: a.port, secure: a.secure, user: a.user, pass: decrypt(a.passEnc!) }) };
}

interface OutMail {
  to: string;
  subject: string;
  text: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}

async function deliver(userId: Types.ObjectId, mail: OutMail) {
  const box = await openMailbox(userId);
  if (!box) throw badRequest("Connect your mailbox in Settings first.");
  if (isTest) {
    outbox.push({ to: mail.to, subject: mail.subject, text: mail.text, html: "" });
    return { messageId: `<test-${Date.now()}@applypilot>`, from: box.user };
  }
  const info = await box.transport.sendMail({ from: box.from, replyTo: box.user, ...mail });
  return { messageId: info.messageId as string, from: box.user };
}

export async function sendTestEmail(userId: Types.ObjectId) {
  const box = await MailAccount.findOne({ userId });
  if (!box) throw badRequest("Connect your mailbox first.");
  return deliver(userId, {
    to: box.user,
    subject: "ApplyPilot test email",
    text: "This test came from your own mailbox through ApplyPilot. Applications you approve will be sent the same way.",
  });
}

/** Emails one approved application from the user's mailbox, with their resume attached. */
export async function emailApplication(
  userId: Types.ObjectId,
  app: { greeting?: string | null; paragraphs: { sentences: { text: string }[] }[]; signoff?: string | null },
  job: { title: string; company: string; recipient?: string | null },
  name: string,
) {
  const to = job.recipient ?? "";
  const letter = [app.greeting ?? "", ...app.paragraphs.map((p) => p.sentences.map((s) => s.text).join(" ")), app.signoff ?? ""].filter(Boolean).join("\n\n");
  const profile = await Profile.findOne({ userId }).select("+pdfEnc resumeFile");
  const attachments = profile?.pdfEnc
    ? [{ filename: `${(name || "Resume").replace(/[^\p{L}\p{N} ._-]/gu, "")} - Resume.pdf`, content: decryptBuffer(profile.pdfEnc), contentType: "application/pdf" }]
    : [];
  const sent = await deliver(userId, { to, subject: `Application: ${job.title}${name ? ` — ${name}` : ""}`, text: letter, attachments });
  return { ...sent, attached: attachments.length > 0 };
}
