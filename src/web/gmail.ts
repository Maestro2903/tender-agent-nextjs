import "server-only";
/**
 * Gmail through Nodemailer. It runs here on Vercel because the backend's free host blocks the mail ports.
 * GMAIL_APP_PASSWORD is a Google app password, not the account's own password.
 */
import nodemailer from "nodemailer";

const user = () => process.env.GMAIL_USER?.trim();
const pass = () => process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, ""); // Google shows it in groups of four

export const gmailReady = (): boolean => !!user() && !!pass();

export async function sendGmail(m: { to: string[]; subject: string; html: string; text: string }): Promise<void> {
  const at = process.env.SMTP_TEST_PORT && !process.env.VERCEL ? { host: "127.0.0.1", port: Number(process.env.SMTP_TEST_PORT), secure: false, ignoreTLS: true } : { host: "smtp.gmail.com", port: 465, secure: true };
  const mail = nodemailer.createTransport({ ...at, auth: { user: user(), pass: pass() }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000, disableFileAccess: true, disableUrlAccess: true });
  // one address in "to", the others hidden, so people do not see each other's
  await mail.sendMail({ from: { name: "Tender desk", address: user()! }, to: m.to.length === 1 ? m.to[0] : user(), bcc: m.to.length === 1 ? undefined : m.to, subject: m.subject, html: m.html, text: m.text });
}
