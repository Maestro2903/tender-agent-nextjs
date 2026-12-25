import Link from "next/link";
import { Behaviour } from "@/components/Behaviour";
import { Icon } from "@/components/Icon";
import { Page } from "@/components/Page";
import { ProductActions } from "@/components/ProductActions";
import { ProductStage } from "@/components/ProductStage";
import { fmtIst } from "@/agent/time";
import { SEGMENTS } from "@/lib/company-schema";
import { deadline, inr, int, tidyTitle } from "@/lib/format";
import type { ProductView } from "@/lib/views";
import { load } from "@/web/backend";
import type { PageProps } from "@/web/page";

export default async function Route(props: PageProps<{ id: string }>) {
  const { id } = await props.params;
  const { product: p, standards, tenders, viewer } = await load<ProductView>(`/products/${encodeURIComponent(decodeURIComponent(id))}`);
  const seg = SEGMENTS.find((s) => s.value === p.segment)?.label ?? p.segment;
  const soon = Date.now() + 60 * 86_400_000;
  return (
    <Page title={p.name}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/products">Products</Link><Icon name="chevronRight" size={13} /><span>{p.name}</span></nav>
      <header className="rec-head">
        <div className="rec-title"><h1>{p.name}</h1><div className="rec-meta"><span className="tag">{seg}</span><span className="rec-fact">{p.category}</span></div></div>
        {!viewer && <ProductActions product={p} />}
      </header>
      <div className="detail">
        <div className="rec-main pdetail">
          <section className="card pmedia"><ProductStage product={p} /></section>
          <section className="card">
            <div className="card-head"><div><h2>Specifications</h2><p>What a tender&apos;s requirements are compared with</p></div></div>
            {p.specs.length ? <ul className="pspecs">{p.specs.map((s) => <li key={s}><Icon name="check" size={14} />{s}</li>)}</ul> : <p className="card-body muted">No specifications yet. Add them so that tenders match better.</p>}
          </section>
          <section className="card" id="tenders">
            <div className="card-head"><div><h2>Open tenders for this product</h2><p>{tenders.length ? `${tenders.length} matched, best score first` : "None of the open tenders asks for it"}</p></div></div>
            {tenders.length > 0 && <ul className="ptenders">{tenders.slice(0, 25).map((t) => {
              const d = deadline(t.bid_end_at);
              return <li key={t.tender_id}><Link href={`/tenders/${encodeURIComponent(t.tender_id)}`}><b className="pscore">{t.score ?? "–"}</b><span><b>{tidyTitle(t.title) || t.ref_no}</b><small className="mono">{t.ref_no}</small></span><small className={d && (d.tone === "bad" || d.tone === "severe") ? "st-bad" : undefined}>{d ? d.text : "No date"}</small></Link></li>;
            })}</ul>}
          </section>
        </div>
        <aside className="rail">
          <section className="card pfacts">
            <h2>Price and supply</h2>
            <dl>
              <div><dt>Unit price</dt><dd>{inr(p.unit_price_inr[0])} to {inr(p.unit_price_inr[1])}</dd></div>
              <div><dt>Capacity</dt><dd>{int(p.monthly_capacity)} a month</dd></div>
            </dl>
          </section>
          <section className="card pfacts">
            <h2>Size</h2>
            <dl>
              <div><dt>Width</dt><dd>{int(p.dimensions_mm.width)} mm</dd></div>
              <div><dt>Depth</dt><dd>{int(p.dimensions_mm.depth)} mm</dd></div>
              <div><dt>Height</dt><dd>{int(p.dimensions_mm.height)} mm</dd></div>
            </dl>
          </section>
          <section className="card pfacts">
            <h2>Standards</h2>
            {standards.length ? <ul>{standards.map((s) => {
              const end = s.validTill ? new Date(s.validTill).getTime() : null;
              return <li key={s.name}><span>{s.name}</span>{!s.held ? <Link className="pill warn" href="/company#licences">No licence added</Link> : end && end < Date.now() ? <span className="pill bad">Expired</span> : end && end < soon ? <span className="pill warn">Till {fmtIst(s.validTill!, { time: false })}</span> : <span className="pill ok">Licensed</span>}</li>;
            })}</ul> : <p className="muted small">None named</p>}
          </section>
          <section className="card pfacts">
            <h2>Materials</h2>
            <p className="ptags">{p.materials.length ? p.materials.map((m) => <span className="tag" key={m}>{m}</span>) : <span className="muted small">None named</span>}</p>
          </section>
          {p.keywords.length > 0 && <section className="card pfacts"><h2>Other names buyers use</h2><p className="ptags">{p.keywords.map((k) => <span className="tag" key={k}>{k}</span>)}</p></section>}
        </aside>
      </div>
      <Behaviour name="viewer3d" />
    </Page>
  );
}
