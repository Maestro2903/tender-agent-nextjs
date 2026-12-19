import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getDb } from "../../agent/db";
import { loadSettings } from "../../agent/settings";
import { ask } from "../../agent/space";
import type { ChatTurn } from "../../agent/models/router";
import { answerSources, docViewUrl, modelLabel, renderAnswer, usd } from "../../lib/format";

/** Questions a day the read-only demo login can ask (each one is a Claude call). */
const DEMO_ASKS_PER_DAY = 20;

/** Agent space: answer a question about one to three tenders, with verified citations. */
export const POST: APIRoute = async ({ request, locals }) => {
  const body = (await request.json().catch(() => null)) as { tenderIds?: string[]; question?: string; history?: ChatTurn[] } | null;
  const ids = (body?.tenderIds ?? []).filter((x) => typeof x === "string").slice(0, 3);
  const question = String(body?.question ?? "").trim().slice(0, 2000);
  if (!ids.length || !question) return Response.json({ error: "Pick a tender and ask a question" }, { status: 400 });
  if (locals.role === "viewer") {
    const db = await getDb(env);
    const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
    const used = await db.prepare("SELECT COUNT(*) AS n FROM asks WHERE by = ?1 AND created_at > ?2").bind(locals.user, since).first<{ n: number }>();
    if ((used?.n ?? 0) >= DEMO_ASKS_PER_DAY) {
      return Response.json({ error: `The demo login can ask ${DEMO_ASKS_PER_DAY} questions a day, and today's are used up. Try again tomorrow.` }, { status: 429 });
    }
  }
  try {
    const settings = await loadSettings(env);
    const res = await ask(env, settings, ids, question, (body?.history ?? []).slice(-8));
    const db = await getDb(env);
    const id = crypto.randomUUID();
    await db.prepare("INSERT INTO asks (id, tender_ids, question, answer, by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
      .bind(id, ids.slice().sort().join(","), question, JSON.stringify(res), locals.user, new Date().toISOString())
      .run();
    const sources = answerSources(res.answer, res.claims).map((s) => ({ ...s, href: docViewUrl(s.tenderId, s.fileId, s.page) }));
    return Response.json({
      id,
      ...res,
      html: renderAnswer(res.answer, res.claims, ids.length > 1),
      sources,
      meta: `${modelLabel(res.model)} · read ${res.chunksRead.length} part${res.chunksRead.length === 1 ? "" : "s"}${res.costUsd ? ` · ${usd(res.costUsd)}` : ""}`,
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
};
