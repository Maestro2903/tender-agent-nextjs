import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { Ledger } from "../../../agent/ledger";
import { agentStub } from "../../../agent/scheduler";

/** The current run and, for a given run, its log events after `after`. */
export const GET: APIRoute = async ({ url }) => {
  const ledger = new Ledger(env);
  const { runId, run } = await agentStub().status();
  const watch = url.searchParams.get("run");
  const after = Number(url.searchParams.get("after") ?? 0);
  const events = watch ? await ledger.events(watch, after) : [];
  const watched = watch && watch !== runId ? await ledger.getRun(watch) : null;
  return Response.json({ running: !!runId, runId, run, watched, events });
};
