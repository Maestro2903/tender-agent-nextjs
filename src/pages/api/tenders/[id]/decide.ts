import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getDb } from "../../../../agent/db";
import { TenderStore } from "../../../../agent/store";

const ALLOWED = new Set(["bid", "no_bid", "hold"]);

/** A person's decision. The only code path that writes the human_* columns. */
export const POST: APIRoute = async ({ params, request, locals, redirect }) => {
  const id = params.id!;
  const form = await request.formData();
  const decision = String(form.get("decision") ?? "");
  const reason = String(form.get("reason") ?? "").trim().slice(0, 2000);
  if (!ALLOWED.has(decision) || !reason) return redirect(`/tenders/${encodeURIComponent(id)}?saved=error`, 303);
  const store = new TenderStore(env);
  const t = await store.get(id);
  if (!t) return new Response("Tender not found", { status: 404 });
  const db = await getDb(env);
  const now = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE tenders SET human_decision = ?2, human_reason = ?3, human_by = ?4, human_at = ?5, reviewed_at = COALESCE(reviewed_at, ?5) WHERE tender_id = ?1")
      .bind(id, decision, reason, locals.user, now),
    db.prepare("INSERT INTO decisions (tender_id, decision, reason, by, at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(id, decision, reason, locals.user, now),
  ]);
  if (t.status === "updated") {
    t.status = "scored";
    await store.save(t);
  }
  return redirect(`/tenders/${encodeURIComponent(id)}?saved=1`, 303);
};
