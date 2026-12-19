import type { APIRoute } from "astro";
import { agentStub } from "../../agent/scheduler";

/** Start a run by hand (or return the one already going). */
export const POST: APIRoute = async ({ request, url, redirect }) => {
  const r = await agentStub().startRun("manual", null, url.origin);
  if (request.headers.get("accept")?.includes("application/json")) return Response.json(r);
  return redirect(r.runId ? `/runs/${r.runId}` : "/runs", 303);
};
