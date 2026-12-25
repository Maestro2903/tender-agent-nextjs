import Link from "next/link";
import { Behaviour } from "@/components/Behaviour";
import { BackLink } from "@/components/BackLink";
import { Icon } from "@/components/Icon";
import { Page } from "@/components/Page";
import { ProductActions } from "@/components/ProductActions";
import { ProductStage } from "@/components/ProductStage";
import { RecordNav } from "@/components/RecordNav";
import { fmtIst } from "@/agent/time";
import { SEGMENTS } from "@/lib/company-schema";
import { deadline, inr, int, tidyTitle } from "@/lib/format";
import type { ProductsView, ProductView } from "@/lib/views";
import { load } from "@/web/backend";
import type { PageProps } from "@/web/page";
import { BACK, FORWARD } from "@/lib/motion";

export default async function Route(props: PageProps<{ id: string }>) {
  const { id } = await props.params;
  const [{ product: p, standards, tenders, viewer }, list] = await Promise.all([
    load<ProductView>(`/products/${encodeURIComponent(decodeURIComponent(id))}`),
    load<ProductsView>("/products"),
  ]);
  const all = [...list.products].sort((a, b) => list.tenders[b.id] - list.tenders[a.id]); // the order of the Products page
  const seg = SEGMENTS.find((s) => s.value === p.segment)?.label ?? p.segment;
  const soon = Date.now() + 60 * 86_400_000;
  return (
    <Page title={p.name}>
      <div className="crumbrow"><BackLink href="/products" label="the list" record={{ base: "/products", id: p.id }} /><nav className="crumbs" aria-label="Breadcrumb"><Link transitionTypes={BACK} href="/products">Products</Link><Icon name="chevronRight" size={13} /><span>{p.name}</span></nav><RecordNav base="/products" id={p.id} ids={all.map((x) => x.id)} noun="product" /></div>
      <header className="rec-head">
        <div className="rec-title"><h1>{p.name}</h1><div className="rec-meta"><span className="tag">{seg}</span><span className="rec-fact">{p.category}</span></div></div>
        {!viewer && <ProductActions product={p} />}
      </header>
      <section className="card phero">
        <ProductStage product={p} turn moves all={all} />
        <div className="pinfo">
          <div className="pprice"><small>Unit price</small><b>{inr(p.unit_price_inr[0])} to {inr(p.unit_price_inr[1])}</b></div>
          <dl>
            <div><dt>Capacity</dt><dd>{int(p.monthly_capacity)} a month</dd></div>
            <div><dt>Width</dt><dd>{int(p.dimensions_mm.width)} mm</dd></div>
            <div><dt>Depth</dt><dd>{int(p.dimensions_mm.depth)} mm</dd></div>
            <div><dt>Height</dt><dd>{int(p.dimensions_mm.height)} mm</dd></div>
            {standards.map((s) => {
              const end = s.validTill ? new Date(s.validTill).getTime() : null;
              return <div key={s.name}><dt>{s.name}</dt><dd>{!s.held ? <Link className="pill warn" href="/company#licences">No licence added</Link> : end && end < Date.now() ? <span className="pill bad">Expired</span> : end && end < soon ? <span className="pill warn">Till {fmtIst(s.validTill!, { time: false })}</span> : <span className="pill ok">Licensed</span>}</dd></div>;
            })}
          </dl>
          {p.materials.length > 0 && <><h2>Materials</h2><p className="ptags">{p.materials.map((m) => <span className="tag" key={m}>{m}</span>)}</p></>}
        </div>
      </section>
      <div className="pbelow">
        <section className="card" id="tenders">
          <div className="card-head"><div><h2>Open tenders for this product</h2><p>{tenders.length ? `${tenders.length} matched, best score first` : "None of the open tenders asks for it"}</p></div></div>
          {tenders.length > 0 && <Rows tenders={tenders.slice(0, 6)} />}
          {tenders.length > 6 && <details className="pmore"><summary><span>Show {tenders.length - 6} more</span><span>Show fewer</span></summary><Rows tenders={tenders.slice(6)} /></details>}
        </section>
        <div className="pside">
          <section className="card">
            <div className="card-head"><div><h2>Specifications</h2><p>What a tender&apos;s requirements are compared with</p></div></div>
            {p.specs.length ? <ul className="pspecs">{p.specs.map((s) => <li key={s}><Icon name="check" size={14} />{s}</li>)}</ul> : <p className="card-body muted">No specifications yet. Add them so that tenders match better.</p>}
          </section>
          {p.keywords.length > 0 && <section className="card"><div className="card-head"><div><h2>Other names buyers use</h2></div></div><p className="ptags pnames">{p.keywords.map((k) => <span className="tag" key={k}>{k}</span>)}</p></section>}
        </div>
      </div>
      <Behaviour name="viewer3d" />
    </Page>
  );
}

function Rows({ tenders }: { tenders: ProductView["tenders"] }) {
  return (
    <ul className="ptenders">{tenders.map((t) => {
      const d = deadline(t.bid_end_at);
      return <li key={t.tender_id}><Link transitionTypes={FORWARD} href={`/tenders/${encodeURIComponent(t.tender_id)}`}><b className="pscore">{t.score ?? "–"}</b><span><b>{tidyTitle(t.title) || t.ref_no}</b><small className="mono">{t.ref_no}</small></span><small className={d && (d.tone === "bad" || d.tone === "severe") ? "st-bad" : undefined}>{d ? d.text : "No date"}</small></Link></li>;
    })}</ul>
  );
}
