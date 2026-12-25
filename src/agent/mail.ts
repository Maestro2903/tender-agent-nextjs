/**
 * Email: things that cannot wait (a bid deadline, a portal or bid that needs a person) go out at once, and one
 * morning summary holds the rest. The dashboard sends them through Gmail (src/web/gmail.ts), because this
 * server's free host blocks the mail ports.
 */
import { getDb } from "./db";
import { secret, type Settings } from "./settings";
import { fmtIst, tidyTitle } from "../lib/format";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export interface MailRow { title: string; note: string; side?: string; href?: string; hot?: boolean }
export interface Mail { subject: string; intro?: string; sections: { title?: string; rows: MailRow[] }[]; button?: { label: string; href: string }; settingsUrl: string }

/** Tables and inline styles, because mail programs ignore most of what a browser understands. */
export function mailHtml(m: Mail): string {
  const font = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
  const row = (r: MailRow) => `<tr><td style="padding:12px 0;border-top:1px solid #ebebeb;${font}"><a href="${esc(r.href ?? m.settingsUrl)}" style="color:#171717;text-decoration:none"><span style="display:block;font-size:14px;line-height:20px;font-weight:600">${esc(r.title)}</span><span style="display:block;margin-top:2px;font-size:13px;line-height:19px;color:#6b6b6b">${esc(r.note)}</span></a></td>${r.side ? `<td align="right" valign="top" style="padding:12px 0 12px 16px;border-top:1px solid #ebebeb;white-space:nowrap;${font};font-size:13px;line-height:20px;color:${r.hot ? "#b42318" : "#6b6b6b"}">${esc(r.side)}</td>` : ""}</tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${esc(m.subject)}</title></head>
<body style="margin:0;background:#ffffff"><div style="display:none;max-height:0;overflow:hidden">${esc(m.intro ?? m.sections[0]?.rows[0]?.title ?? "")}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 20px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td colspan="2" style="padding-bottom:24px;${font};font-size:14px;font-weight:600;color:#171717">Tender desk</td></tr>
<tr><td colspan="2" style="padding-bottom:8px;${font};font-size:20px;line-height:28px;font-weight:600;color:#171717">${esc(m.subject)}</td></tr>
${m.intro ? `<tr><td colspan="2" style="padding-bottom:16px;${font};font-size:14px;line-height:22px;color:#525252">${esc(m.intro)}</td></tr>` : ""}
${m.sections.map((s) => `${s.title ? `<tr><td colspan="2" style="padding:20px 0 8px;${font};font-size:13px;color:#6b6b6b">${esc(s.title)}</td></tr>` : ""}${s.rows.map(row).join("")}`).join("")}
${m.button ? `<tr><td colspan="2" style="padding:24px 0"><a href="${esc(m.button.href)}" style="display:inline-block;padding:9px 16px;border-radius:8px;background:#2b46ff;color:#ffffff;text-decoration:none;${font};font-size:14px;font-weight:500">${esc(m.button.label)}</a></td></tr>` : ""}
<tr><td colspan="2" style="padding-top:20px;border-top:1px solid #ebebeb;${font};font-size:12px;line-height:18px;color:#8a8a8a">You get this because your address is under Alerts in <a href="${esc(m.settingsUrl)}" style="color:#6b6b6b">Settings</a>.</td></tr>
</table></td></tr></table></body></html>`;
}
export const mailText = (m: Mail): string =>
  [m.subject, m.intro, ...m.sections.flatMap((s) => [s.title && `\n${s.title}`, ...s.rows.map((r) => `- ${r.title}${r.side ? ` (${r.side})` : ""}\n  ${r.note}${r.href ? `\n  ${r.href}` : ""}`)]), m.button && `\n${m.button.label}: ${m.button.href}`].filter(Boolean).join("\n");

/** Sends one mail to everyone on the list. Throws with the reason when it could not go. */
export async function sendMail(env: Env, to: string[], m: Mail): Promise<void> {
  const token = secret(env, "CRON_SECRET");
  const base = (env.PUBLIC_URL ?? "http://localhost:3100").split(",")[0].trim().replace(/\/$/, "");
  if (!token) throw new Error("Email is not set up yet: CRON_SECRET is missing");
  if (!to.length) throw new Error("Add an email address first, and save");
  const res = await fetch(`${base}/api/mail`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ to, subject: m.subject.slice(0, 200), html: mailHtml(m), text: mailText(m) }),
    signal: AbortSignal.timeout(35_000),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `The mail route answered ${res.status}`);
}

const inDays = (iso: string, now: Date) => {
  const h = (Date.parse(iso) - now.getTime()) / 3_600_000;
  return h < 24 ? `in ${Math.max(1, Math.round(h))} h` : `in ${Math.round(h / 24)} days`;
};

/** The morning summary, or null when there is nothing to say. */
export async function digest(env: Env, settings: Settings, baseUrl: string, now = new Date()): Promise<Mail | null> {
  const db = await getDb(env);
  type Row = { tender_id: string; title: string; buyer_org: string; score: number | null; bid_end_at: string | null };
  const pick = (where: string, order: string, limit: number) =>
    db.prepare(`SELECT tender_id, title, buyer_org, score, bid_end_at FROM tenders WHERE duplicate_of IS NULL AND deleted_at IS NULL AND ${where} ORDER BY ${order} LIMIT ${limit}`).bind(now.toISOString()).all<Row>().then((r) => r.results);
  const waiting = "human_decision IS NULL AND decision IN ('shortlist', 'review', 'expiring') AND bid_end_at > ?1";
  const [bids, top, count] = await Promise.all([
    pick("human_decision = 'bid' AND bid_end_at > ?1", "bid_end_at", 8),
    pick(waiting, "score DESC NULLS LAST, bid_end_at", 5),
    db.prepare(`SELECT COUNT(*) AS n FROM tenders WHERE duplicate_of IS NULL AND deleted_at IS NULL AND ${waiting}`).bind(now.toISOString()).first<{ n: number }>(),
  ]);
  if (!bids.length && !top.length) return null;
  const row = (t: Row): MailRow => ({
    title: tidyTitle(t.title).slice(0, 110), note: [t.score === null ? "" : `Score ${Math.round(t.score)}`, t.buyer_org, t.bid_end_at ? `closes ${fmtIst(t.bid_end_at)}` : ""].filter(Boolean).join(", "),
    side: t.bid_end_at ? inDays(t.bid_end_at, now) : undefined, hot: !!t.bid_end_at && Date.parse(t.bid_end_at) - now.getTime() < 48 * 3_600_000, href: `${baseUrl}/tenders/${encodeURIComponent(t.tender_id)}`,
  });
  const n = count?.n ?? 0;
  return {
    subject: [n ? `${n} tender${n === 1 ? "" : "s"} to decide` : "", bids.length ? `${bids.length} bid${bids.length === 1 ? "" : "s"} to finish` : ""].filter(Boolean).join(", "),
    sections: [...(bids.length ? [{ title: "You decided to bid", rows: bids.map(row) }] : []), ...(top.length ? [{ title: n > top.length ? `Best ${top.length} of ${n} waiting` : "Waiting for a decision", rows: top.map(row) }] : [])],
    button: { label: "Open the inbox", href: `${baseUrl}/inbox` }, settingsUrl: `${baseUrl}/settings/alerts`,
  };
}
