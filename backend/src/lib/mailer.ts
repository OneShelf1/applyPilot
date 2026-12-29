import nodemailer from "nodemailer";
import { env, isTest } from "../config/env.js";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** In tests, mails are collected here instead of sent. */
export const outbox: Mail[] = [];

// A login without a password can't send: keep printing emails to the console until it's filled in.
const smtpReady = Boolean(env.SMTP_HOST) && !(env.SMTP_USER && !env.SMTP_PASS);
if (env.SMTP_HOST && !smtpReady && !isTest) {
  console.warn("SMTP_HOST is set but SMTP_PASS is empty: emails are printed here instead of sent. Add the app password to .env and restart.");
}

const transport = smtpReady
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    })
  : null;

export async function sendMail(mail: Mail) {
  if (isTest) {
    outbox.push(mail);
    return;
  }
  if (!transport) {
    // Development without SMTP: print the email so the link can be clicked from the console.
    console.log(`\n✉  Email to ${mail.to}: ${mail.subject}\n${mail.text}\n`);
    return;
  }
  await transport.sendMail({ from: env.MAIL_FROM, ...mail });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function layout(title: string, body: string, cta?: { label: string; url: string }) {
  const button = cta
    ? `<p style="margin:28px 0"><a href="${esc(cta.url)}" style="background:#4f46e5;color:#fff;padding:12px 20px;border-radius:9px;text-decoration:none;font-weight:600">${esc(cta.label)}</a></p>
       <p style="color:#596070;font-size:13px">Or paste this link into your browser:<br><span style="word-break:break-all">${esc(cta.url)}</span></p>`
    : "";
  return `<div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#101218">
    <h1 style="font-size:20px">${esc(title)}</h1><p style="line-height:1.6">${body}</p>${button}
    <p style="color:#596070;font-size:12px;margin-top:32px">ApplyPilot · If you didn't ask for this, you can ignore this email.</p></div>`;
}

export const emails = {
  verify: (to: string, name: string, url: string): Mail => ({
    to,
    subject: "Confirm your email for ApplyPilot",
    text: `Hi ${name || "there"},\n\nConfirm your email to finish creating your ApplyPilot account:\n${url}\n\nThis link expires in 24 hours.`,
    html: layout("Confirm your email", `Hi ${esc(name || "there")}, confirm your email to finish creating your ApplyPilot account. This link expires in 24 hours.`, { label: "Confirm email", url }),
  }),
  reset: (to: string, url: string): Mail => ({
    to,
    subject: "Reset your ApplyPilot password",
    text: `Someone asked to reset the password for this email.\n\nReset it here (expires in 1 hour):\n${url}\n\nIf this wasn't you, ignore this email; your password hasn't changed.`,
    html: layout("Reset your password", "Someone asked to reset the password for this email. This link expires in 1 hour. If this wasn't you, ignore this email; your password hasn't changed.", { label: "Choose a new password", url }),
  }),
};
