/** Vercel calls this on a schedule (vercel.json). It wakes the backend and asks it to check the run time and reminders. */
import { BACKEND_URL } from "../../../web/backend";

export const maxDuration = 120;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Not allowed" }, { status: 401 });
  const res = await fetch(`${BACKEND_URL}/api/tick`, { method: "POST", headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(110_000) });
  return Response.json(await res.json().catch(() => ({})), { status: res.ok ? 200 : 502 });
}
