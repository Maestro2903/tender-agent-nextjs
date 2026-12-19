import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { agentStub } from "../../../../agent/scheduler";
import { TenderStore } from "../../../../agent/store";

/** Read and score one tender again (new settings, new models, or after adding a key). */
export const POST: APIRoute = async ({ params, url, redirect }) => {
  const id = params.id!;
  const store = new TenderStore(env);
  const t = await store.get(id);
  if (!t) return new Response("Tender not found", { status: 404 });
  // keep the downloaded files; everything after that runs again
  t.steps = t.steps.download === t.version ? { download: t.version } : {};
  t.errors = [];
  await store.save(t);
  const r = await agentStub().startRun("manual", null, url.origin, [id]);
  if (r.started) return redirect(`/runs/${r.runId}?tender=${encodeURIComponent(id)}`, 303);
  return redirect(`/tenders/${encodeURIComponent(id)}?queued=1`, 303);
};
