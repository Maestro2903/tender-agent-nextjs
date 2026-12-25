/** Only the backend calls this, with the secret both sides already share: it sends one email through Gmail. */
import { z } from "zod";
import { sameSecret } from "@/lib/auth";
import { gmailReady, sendGmail } from "@/web/gmail";

export const maxDuration = 30;

const Mail = z.object({ to: z.array(z.email()).min(1).max(10), subject: z.string().min(1).max(200), html: z.string().max(200_000), text: z.string().max(100_000) });

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secret || !sameSecret(given, secret)) return Response.json({ error: "Not allowed" }, { status: 401 });
  if (!gmailReady()) return Response.json({ error: "Email is not set up yet: add GMAIL_USER and GMAIL_APP_PASSWORD on Vercel" }, { status: 503 });
  const mail = Mail.safeParse(await req.json().catch(() => null));
  if (!mail.success) return Response.json({ error: "That email is not complete" }, { status: 400 });
  try {
    await sendGmail(mail.data);
    return Response.json({ ok: true });
  } catch (e) {
    const code = (e as { code?: string }).code;
    console.error("gmail failed", code, (e as Error).message);
    return Response.json({ error: code === "EAUTH" ? "Gmail refused the sign-in. Make a new app password and set it on Vercel" : "Gmail did not take the email. Try again in a few minutes" }, { status: 502 });
  }
}
