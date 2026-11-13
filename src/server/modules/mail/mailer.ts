import nodemailer from "nodemailer";
import { env } from "../../config/env.js";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  /** "none" = email isn't set up, so features that need it say so. */
  mode: "smtp" | "console" | "memory" | "none";
  available: boolean;
  send(m: MailMessage): Promise<void>;
  /** Messages sent so far (memory mode only: for tests). */
  outbox: MailMessage[];
}

const NONE: Mailer = { mode: "none", available: false, outbox: [], send: async () => { throw new Error("Email isn't set up on this server (set SMTP_URL)"); } };

function create(): Mailer {
  const mode = env.MAIL_TRANSPORT === "auto" ? (env.SMTP_URL ? "smtp" : "none") : env.MAIL_TRANSPORT;
  if (mode === "none") return NONE;
  if (mode === "memory") {
    const outbox: MailMessage[] = [];
    return { mode, available: true, outbox, send: async (m) => void outbox.push(m) };
  }
  if (mode === "console") {
    // Development only: the message, including its link, is printed in the server log.
    if (env.NODE_ENV === "production") {
      console.error("[mail] MAIL_TRANSPORT=console is refused in production (links would be written to the logs). Email is off.");
      return NONE;
    }
    return { mode, available: true, outbox: [], send: async (m) => console.log(`\n[mail] To: ${m.to}\n[mail] Subject: ${m.subject}\n${m.text}\n`) };
  }
  if (!env.SMTP_URL) {
    console.error("[mail] MAIL_TRANSPORT=smtp needs SMTP_URL. Email is off.");
    return NONE;
  }
  const transport = nodemailer.createTransport(env.SMTP_URL);
  return {
    mode: "smtp",
    available: true,
    outbox: [],
    send: async (m) => void (await transport.sendMail({ from: env.MAIL_FROM, to: m.to, subject: m.subject, text: m.text, html: m.html })),
  };
}

let mailer: Mailer | null = null;
export const getMailer = (): Mailer => (mailer ??= create());
/** Tests: swap the mailer (or pass null to rebuild it from the environment). */
export function setMailer(m: Mailer | null): void {
  mailer = m;
}
export const memoryMailer = (): Mailer => ({ mode: "memory", available: true, outbox: [], send: async function (this: Mailer, m) { this.outbox.push(m); } });

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function layout(heading: string, intro: string, buttonLabel: string, url: string, outro: string): Pick<MailMessage, "text" | "html"> {
  return {
    text: `${heading}\n\n${intro}\n\n${url}\n\n${outro}\n\n— MEKNOVIA`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;color:#111">
<h2 style="margin:0 0 12px">${esc(heading)}</h2>
<p style="line-height:1.5">${esc(intro)}</p>
<p><a href="${esc(url)}" style="display:inline-block;background:#f5b301;color:#0a0a0a;text-decoration:none;font-weight:600;padding:10px 20px;border-radius:999px">${esc(buttonLabel)}</a></p>
<p style="color:#555;font-size:13px;line-height:1.5">Or paste this link into your browser:<br>${esc(url)}</p>
<p style="color:#555;font-size:13px;line-height:1.5">${esc(outro)}</p></div>`,
  };
}

export function passwordResetMessage(to: string, url: string, minutes: number): MailMessage {
  return {
    to,
    subject: "Reset your MEKNOVIA password",
    ...layout("Reset your password", `Someone asked to reset the password for this account. The link works once and expires in ${minutes} minutes.`, "Choose a new password", url, "If that wasn't you, ignore this email. Your password stays as it is."),
  };
}

export function verifyEmailMessage(to: string, url: string, hours: number): MailMessage {
  return {
    to,
    subject: "Confirm your email for MEKNOVIA",
    ...layout("Confirm your email", `Confirm that this address is yours. The link works once and expires in ${hours} hours.`, "Confirm email", url, "If you didn't create a MEKNOVIA account, ignore this email."),
  };
}
