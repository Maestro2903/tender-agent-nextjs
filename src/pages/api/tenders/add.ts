import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { GEM_BASE } from "../../../agent/collect/gem";
import { parseIstDatetime } from "../../../agent/extract/parsers";
import { isPdf, readPdf, sha256Hex } from "../../../agent/read/pdf";
import { agentStub } from "../../../agent/scheduler";
import { newTender, TenderStore } from "../../../agent/store";
import { nowIso } from "../../../agent/time";
import type { Listing } from "../../../agent/types";

const MAX_UPLOAD = 24 * 1024 * 1024; // fits both R2 and KV storage

function listing(patch: Partial<Listing> & Pick<Listing, "portal" | "portalId">): Listing {
  return {
    refNo: "", title: "", buyerOrg: "", buyerDept: "", buyerOffice: "", location: "", categoryIds: [], quantity: null,
    publishedAt: null, bidEndAt: null, bidOpenAt: null, detailUrl: "", documentUrls: [], matchedTerms: ["added by hand"],
    isReverseAuction: false, parentPortalId: null, ...patch,
  };
}

const back = (msg: string) => `/add?error=${encodeURIComponent(msg)}`;

/** Add a tender by GeM link, or by uploading its PDFs; then process just that tender. */
export const POST: APIRoute = async ({ request, redirect, url }) => {
  const form = await request.formData();
  const store = new TenderStore(env);
  let tenderId: string;

  if (form.get("mode") === "gem") {
    const raw = String(form.get("gem") ?? "").trim();
    const id = /showbidDocument\/(\d{5,12})/.exec(raw)?.[1] ?? (/^\d{5,12}$/.test(raw) ? raw : null);
    if (!id) return redirect(back("Paste a GeM bid document link (…/showbidDocument/12345678) or its number"), 303);
    const l = listing({ portal: "gem", portalId: id, refNo: id, detailUrl: `${GEM_BASE}/showbidDocument/${id}`, documentUrls: [`${GEM_BASE}/showbidDocument/${id}`] });
    const { tender } = await store.upsertListing(l);
    tenderId = tender.tenderId;
  } else {
    const title = String(form.get("title") ?? "").trim();
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!title) return redirect(back("Give the tender a title"), 303);
    if (!files.length) return redirect(back("Choose at least one PDF"), 303);
    const portalId = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
    const closes = String(form.get("closes") ?? "").trim();
    const t = newTender(
      listing({
        portal: "upload",
        portalId,
        refNo: String(form.get("ref") ?? "").trim() || `upload-${portalId.slice(0, 6)}`,
        title: title.slice(0, 500),
        buyerOrg: String(form.get("buyer") ?? "").trim().slice(0, 300),
        location: String(form.get("location") ?? "").trim().slice(0, 120),
        bidEndAt: closes ? parseIstDatetime(closes.replace("T", " ")) : null,
      }),
    );
    let n = 0;
    for (const f of files.slice(0, 8)) {
      if (f.size > MAX_UPLOAD) return redirect(back(`${f.name} is larger than 24 MB`), 303);
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (!isPdf(bytes)) return redirect(back(`${f.name} is not a PDF`), 303);
      const pdf = await readPdf(bytes).catch(() => null);
      if (!pdf) return redirect(back(`${f.name} could not be opened as a PDF`), 303);
      n++;
      t.documents.push(
        await store.putDocument(t, {
          fileId: n === 1 ? "doc" : `doc-${n}`,
          kind: n === 1 ? "nit" : "other",
          sourceUrl: `upload:${f.name}`,
          sha256: await sha256Hex(bytes),
          mime: "application/pdf",
          bytes: bytes.length,
          pages: pdf.pageCount,
          fetchedAt: nowIso(),
        }, bytes),
      );
    }
    t.steps.download = t.version;
    await store.save(t);
    await store.addChange(t.tenderId, 1, `Added by hand with ${n} PDF${n === 1 ? "" : "s"}`);
    tenderId = t.tenderId;
  }

  const r = await agentStub().startRun("manual", null, url.origin, [tenderId]);
  if (r.started) return redirect(`/runs/${r.runId}?tender=${encodeURIComponent(tenderId)}`, 303);
  return redirect(`/tenders/${encodeURIComponent(tenderId)}?queued=1`, 303);
};
