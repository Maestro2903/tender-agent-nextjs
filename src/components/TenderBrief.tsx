"use client";
/**
 * What the buyer wants built, and what the agreement says. Every line carries the page it came from; a line
 * the checks could not confirm says so, because that is where a person should look first.
 */
import { useMemo, useState } from "react";
import type { Product } from "@/agent/kb";
import { TERM_TOPICS, type TermTopic } from "@/agent/labels";
import type { Brief, Evidence } from "@/agent/types";
import type { Activity } from "@/lib/views";
import { docViewUrl, inr, int } from "@/lib/format";
import { Behaviour } from "./Behaviour";
import { Icon } from "./Icon";
import { Drawing } from "./PdfCrop";
import { ProductStage } from "./ProductStage";
import { ReadPanel, ReadStatus } from "./TenderActivity";

function Proof({ e, tenderId }: { e: Evidence; tenderId: string }) {
  return (
    <span className="proof">
      {e.ok
        ? <span className="pok" title={e.scan ? "Read from a scan. Two models read the page separately and agree" : "The quote is on the page, word for word"}><Icon name="check" size={13} /><span className="visually-hidden">Checked</span></span>
        : <span className="pill warn" title={`Not fully confirmed. The page says: “${e.quote}”`}>Check</span>}
      <a className="cite" href={docViewUrl(tenderId, e.fileId, e.page)} title={`“${e.quote}”`}>p.{e.page} {e.fileId}</a>
    </span>
  );
}

/** Schedules write "Each" or "Nos"; both are a count. */
const unit = (u: string) => (/^(each|nos?\.?|)$/i.test(u.trim()) ? "nos" : u.toLowerCase());
const size = (w: number | null, d: number | null, h: number | null) => [w, d, h].map((x) => (x ? int(x) : "?")).join(" × ");

export function Design({ tenderId, brief, problem, fits, viewer, activity, documents, stale }: { activity: Activity; documents: number; stale: boolean; tenderId: string; brief: Brief | null; problem?: string | null; fits: (Product | null)[]; viewer: boolean }) {
  const [at, setAt] = useState(0);
  if (!brief) return <ReadPanel id={tenderId} first={activity} viewer={viewer} documents={documents} problem={problem} />;
  const loose = brief.figures.filter((f) => !brief.items.some((i) => i.figures.includes(f.id)));
  const item = brief.items[at];
  const product = fits[at] ?? null;
  const drawings = item?.figures.map((id) => brief.figures.find((f) => f.id === id)!).filter(Boolean) ?? [];
  const specs = brief.items.flatMap((i) => [...i.counts, ...i.specs]);
  const rows = item && product ? ([["Width", item.width, product.dimensions_mm.width], ["Depth", item.depth, product.dimensions_mm.depth], ["Height", item.height, product.dimensions_mm.height]] as const).filter(([, n]) => n) : [];
  return (
    <>
      <ReadStatus id={tenderId} first={activity} viewer={viewer} stale={stale} />
      <p className="briefsum">{brief.items.length} item{brief.items.length === 1 ? "" : "s"}, {brief.figures.length ? `${brief.figures.length} drawing${brief.figures.length === 1 ? "" : "s"} or photo${brief.figures.length === 1 ? "" : "s"}` : "no drawings"}. {specs.filter((s) => s.ok).length} of {specs.length} details are confirmed on their page.{brief.total.printed && brief.total.added ? brief.total.added === brief.total.printed ? <> The quantities add up to the bid&apos;s own total, {int(brief.total.printed)}.</> : <b className="st-warn"> The quantities add up to {int(brief.total.added)}, but the bid says {int(brief.total.printed)}. Check them before you price.</b> : null}</p>
      {item ? (
        <div className={`card design${brief.items.length > 1 ? "" : " one"}`}>
          {brief.items.length > 1 && (
            <div className="design-list" role="listbox" aria-label="Items">
              {brief.items.map((x, i) => {
                const doubt = [...x.specs, ...x.counts].filter((s) => !s.ok).length;
                return (
                  <button key={i} type="button" role="option" aria-selected={i === at} onClick={() => setAt(i)}>
                    <b>{x.name}</b>
                    <small>{x.quantity ? `${int(x.quantity)} ${unit(x.unit)}` : "Quantity not stated"}{x.figures.length ? `, ${x.figures.length === 1 ? "drawing" : `${x.figures.length} drawings`}` : ""}{doubt ? `, ${doubt} to check` : ""}</small>
                  </button>
                );
              })}
            </div>
          )}
          <div className="design-item" key={at}>
            <header><h2>{item.name}</h2><p>{item.quantity ? `${int(item.quantity)} ${unit(item.unit)}` : "Quantity not stated"}{item.width || item.depth || item.height ? `, ${size(item.width, item.depth, item.height)} mm` : ""}</p></header>
            <div className="design-pair">
              <div>
                <h3>The buyer asks for</h3>
                {drawings.length ? drawings.map((f) => <Drawing key={f.id} tenderId={tenderId} figure={f} />) : <div className="nodrawing"><Icon name="file" size={18} /><span>No drawing for this item in the documents</span></div>}
              </div>
              <div>
                <h3>Closest product we make</h3>
                {product ? (
                  <div className="ourmatch">
                    <ProductStage product={product} />
                    <p><b>{product.name}</b><span>{inr(product.unit_price_inr[0])} to {inr(product.unit_price_inr[1])}, {int(product.monthly_capacity)} a month</span></p>
                  </div>
                ) : <div className="nodrawing"><Icon name="package" size={18} /><span>Nothing we make matches this item</span>{!viewer && <a className="btn sm" href="/products">Add it to Products</a>}</div>}
              </div>
            </div>
            {rows.length > 0 && (
              <table className="sizes">
                <thead><tr><th>Size, mm</th><th className="num">Buyer</th><th className="num">Ours</th><th className="num">Difference</th></tr></thead>
                <tbody>{rows.map(([label, asked, ours]) => {
                  const d = ours - asked!;
                  return <tr key={label}><td>{label}</td><td className="num">{int(asked!)}</td><td className="num">{int(ours)}</td><td className="num">{d === 0 ? <span className="st-ok">Same</span> : <span className={Math.abs(d) / asked! > 0.05 ? "st-warn" : undefined}>{d > 0 ? "+" : "−"}{int(Math.abs(d))}</span>}</td></tr>;
                })}</tbody>
              </table>
            )}
            {item.specs.length + item.counts.length > 0 && <dl className="specs">{item.counts.map((q, i) => <div key={`q${i}`}><dt>{i ? "" : "Quantity"}</dt><dd>{int(q.count)}{i === item.counts.length - 1 && i > 0 ? <span className="faint">, {int(item.quantity!)} in all</span> : null}</dd><Proof e={q} tenderId={tenderId} /></div>)}{item.specs.map((s, i) => <div key={i}><dt>{s.label}</dt><dd>{s.value}</dd><Proof e={s} tenderId={tenderId} /></div>)}</dl>}
          </div>
        </div>
      ) : <div className="card empty dotted"><h2>No product details in these documents</h2><p>The buyer describes the items only by their GeM category.</p></div>}
      {loose.length > 0 && <section className="card"><div className="card-head"><div><h2>Other drawings</h2><p>Not matched to one item</p></div></div><div className="loose">{loose.map((f) => <Drawing key={f.id} tenderId={tenderId} figure={f} />)}</div></section>}
      <Behaviour key={at} name="viewer3d" />
    </>
  );
}

export function Terms({ tenderId, brief, problem, viewer, activity, documents, stale }: { activity: Activity; documents: number; stale: boolean; tenderId: string; brief: Brief | null; problem?: string | null; viewer: boolean }) {
  const [only, setOnly] = useState<TermTopic | "check" | null>(null);
  const groups = useMemo(() => (Object.keys(TERM_TOPICS) as TermTopic[]).map((k) => ({ k, terms: (brief?.terms ?? []).filter((t) => t.topic === k) })).filter((g) => g.terms.length), [brief]);
  if (!brief) return <ReadPanel id={tenderId} first={activity} viewer={viewer} documents={documents} problem={problem} />;
  if (!brief.terms.length) return <div className="card empty dotted"><h2>No special terms found</h2><p>Only GeM&apos;s general terms apply.</p></div>;
  const doubt = brief.terms.filter((t) => !t.ok).length;
  return (
    <>
      <ReadStatus id={tenderId} first={activity} viewer={viewer} stale={stale} />
      <div className="tabs" role="group" aria-label="Show">
        <button type="button" aria-pressed={!only} onClick={() => setOnly(null)}>All<span className="count">{brief.terms.length}</span></button>
        {doubt > 0 && <button type="button" aria-pressed={only === "check"} onClick={() => setOnly("check")}>To check<span className="count">{doubt}</span></button>}
        {groups.map((g) => <button key={g.k} type="button" aria-pressed={only === g.k} onClick={() => setOnly(g.k)}>{TERM_TOPICS[g.k]}<span className="count">{g.terms.length}</span></button>)}
      </div>
      <section className="card terms">
        {groups.map((g) => {
          const list = g.terms.filter((t) => !only || only === g.k || (only === "check" && !t.ok));
          return list.length ? <div key={g.k}><h2>{TERM_TOPICS[g.k]}</h2><ul>{list.map((t, i) => <li key={i}><span>{t.summary}</span><Proof e={t} tenderId={tenderId} /></li>)}</ul></div> : null;
        })}
      </section>
    </>
  );
}
