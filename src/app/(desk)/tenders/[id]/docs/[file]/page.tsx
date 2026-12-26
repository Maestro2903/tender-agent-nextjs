import Link from "next/link";
import { redirect } from "next/navigation";
import { Page } from "@/components/Page";
import { Behaviour } from "@/components/Behaviour";
import { BackLink } from "@/components/BackLink";
import { CountInput } from "@/components/NumberInput";
import { Icon } from "@/components/Icon";
import { FIELD_LABELS } from "@/agent/labels";
import { isVerified } from "@/agent/types";
import { claimValue, DOC_LABEL, docViewUrl, fileSize, fileUrl, PORTAL_NAME, portalLink, tidyTitle } from "@/lib/format";
import type { DocView } from "@/lib/views";
import { load } from "@/web/backend";
import { css, query, type PageProps } from "@/web/page";
import { BACK } from "@/lib/motion";

export default async function Route(props: PageProps<{ id: string; file: string }>) {
  const params = await props.params;
  const id = decodeURIComponent(params.id);
  const fileId = decodeURIComponent(params.file);
  const { tender: t } = await load<DocView>(`/tender/${encodeURIComponent(id)}`);
  const doc = t.documents.find((d) => d.fileId === fileId);
  if (!doc) redirect(`/tenders/${encodeURIComponent(id)}`);
  const pages = doc.pages ?? 0;
  const page = Math.max(1, Math.min(pages || 9999, Number((await query(props)).get("page")) || 1));
  const title = tidyTitle(t.listing.title) || t.listing.refNo || t.tenderId;
  const onPortal = portalLink(t.listing);
  // What the agent took from this document, in page order; one line per fact.
  const facts = t.claims
    .filter((c) => c.fileId === fileId && isVerified(c) && c.source !== "system2" && FIELD_LABELS[c.field])
    .sort((a, b) => a.page - b.page || a.field.localeCompare(b.field))
    .filter((c, i, all) => all.findIndex((x) => x.field === c.field && x.value === c.value) === i)
    .slice(0, 80);
  return (
    <Page fill title={`${DOC_LABEL[doc.kind] ?? doc.kind} · ${t.listing.refNo || t.tenderId}`}>
      <div className="crumbrow">
        <BackLink href={`/tenders/${encodeURIComponent(id)}`} label="the tender" />
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link transitionTypes={BACK} href="/">Tenders</Link><Icon name="chevronRight" size={13} />
        <Link transitionTypes={BACK} href={`/tenders/${encodeURIComponent(id)}`} className="mono">{t.listing.refNo || t.tenderId}</Link><Icon name="chevronRight" size={13} />
        <span>{DOC_LABEL[doc.kind] ?? doc.kind}</span>
      </nav>
      </div>

      <div className="head pdfhead">
        <div style={css("min-width:0")}>
          <h1>{DOC_LABEL[doc.kind] ?? doc.kind}</h1>
          <p className="clip">{title}</p>
        </div>
        <div className="actions">
          <a className="btn" href={fileUrl(id, fileId, { page })} target="_blank" rel="noopener" data-pdf-newtab><Icon name="external" size={15} />Open in new tab</a>
          <a className="btn" href={fileUrl(id, fileId, { download: true })} download><Icon name="download" size={15} />Download</a>
          {onPortal && <a className="btn ghost" href={onPortal.href} target="_blank" rel="noopener" data-copy={onPortal.copy} data-copy-note={onPortal.note}><Icon name="globe" size={15} />Open on {PORTAL_NAME[t.listing.portal] ?? "the portal"}</a>}
        </div>
      </div>

      <div className="pdfbar">
        {t.documents.length > 1 && (
          <nav className="tabs intool" aria-label="Documents">
            {t.documents.map((d, ki) => (
              <Link key={ki} href={docViewUrl(id, d.fileId)} aria-current={d.fileId === fileId ? "page" : undefined}>
                {DOC_LABEL[d.kind] ?? d.kind}<span className="count">{d.pages ?? "?"}</span>
              </Link>
            ))}
          </nav>
        )}
        <span className="faint small">{pages ? `${pages} pages` : "Pages not counted"}, {fileSize(doc.bytes)}</span>
        <div className="zoom" role="group" aria-label="Zoom">
          <button className="iconbtn" type="button" data-zoom="out" aria-label="Zoom out" title="Zoom out"><Icon name="minus" size={15} /></button>
          <button className="zoomlabel mono" type="button" data-zoom="fit" title="Fit to width" aria-label="Fit to width">Fit</button>
          <button className="iconbtn" type="button" data-zoom="in" aria-label="Zoom in" title="Zoom in"><Icon name="plus" size={15} /></button>
        </div>
        <form className="pagejump" data-pagejump data-local>
          <label htmlFor="pg">Page</label>
          <CountInput id="pg" name="page" min="1" max={pages || undefined} defaultValue={page} />
          {pages ? <span className="faint small">of {pages}</span> : null}
          <button className="btn sm visually-hidden" type="submit">Go</button>
          <span className="recnav"><span><button type="button" data-step="-1" aria-label="Previous page" title="Previous page"><Icon name="chevronLeft" size={15} /></button><button type="button" data-step="1" aria-label="Next page" title="Next page"><Icon name="chevronRight" size={15} /></button></span></span>
        </form>
      </div>

      <div className="pdfgrid">
        <div key={fileId} className="card pdfframe" data-pdf data-src={fileUrl(id, fileId)} data-page={page}>
          <div className="pdfscroll" data-pdf-scroll tabIndex={0} aria-label={`${DOC_LABEL[doc.kind] ?? doc.kind}, pages`}>
            <div className="pdfpages" data-pdf-pages suppressHydrationWarning></div>
            <p className="pdfloading" data-pdf-loading>Loading the document</p>
          </div>
          <div className="pdf-fallback" hidden data-pdf-fallback>
            <span className="glyph"><Icon name="file" size={22} /></span>
            <h2>This document could not be shown here</h2>
            <p>Open it in a new tab (your browser's PDF viewer or app) or save it.</p>
            <div className="actions">
              <a className="btn primary" href={fileUrl(id, fileId, { page })} target="_blank" rel="noopener"><Icon name="external" size={15} />Open in new tab</a>
              <a className="btn" href={fileUrl(id, fileId, { download: true })} download><Icon name="download" size={15} />Download</a>
            </div>
          </div>
        </div>

        <aside className="card pdfrail">
          <div className="card-head"><div><h2>Read from this document</h2><p>{facts.length ? `${facts.length} facts, each checked against the page` : "No facts were taken from this document"}</p></div></div>
          {facts.length > 0 && (
            <ul className="factlist">
              {facts.map((c, ki) => (
                <li key={ki}>
                  <button type="button" className="fact" data-goto={c.page} data-quote={c.quote} title={`“${c.quote}”`}>
                    <span className="f-top"><b>{FIELD_LABELS[c.field] ?? c.field}</b><span className="pg mono">p.{c.page}</span></span>
                    <span className="f-val">{claimValue(c.field, c.value || c.text)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {t.documents.length > 0 && (
            <div className="card-body pdfdocs">
              <h3>All documents</h3>
              {t.documents.map((d, ki) => (
                <Link key={ki} href={docViewUrl(id, d.fileId)} className={d.fileId === fileId ? "on" : ""}>
                  <span className="fileglyph">PDF</span>
                  <span><b>{DOC_LABEL[d.kind] ?? d.kind}</b><span className="tiny faint">{d.pages ?? "?"} pages, {fileSize(d.bytes)}</span></span>
                </Link>
              ))}
            </div>
          )}
        </aside>
      </div>

        <Behaviour key={fileId} name="pdf" />
    </Page>
  );
}
