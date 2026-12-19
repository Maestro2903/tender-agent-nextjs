import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { tick } from "../../agent/scheduler";

/** Run the schedule check now (the cron does this every 5 minutes). */
export const POST: APIRoute = async ({ url }) => {
  const at = url.searchParams.get("at");
  const log = await tick(env, at ? new Date(at) : new Date(), url.origin);
  return Response.json({ log });
};
