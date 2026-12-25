import Link from "next/link";
import { App } from "../../components/App";
import { Behaviour } from "../../components/Behaviour";
import { Icon } from "../../components/Icon";
import { ProductStage } from "../../components/ProductStage";
import { getKb } from "../../agent/kb";
import { inr, int } from "../../lib/format";
import type { CompanyView } from "../../lib/views";
import { load } from "../../web/backend";
import { css, query, type PageProps } from "../../web/page";

export default async function Page(props: PageProps) {
  const kb = getKb();
  const { shell, company: c } = await load<CompanyView>("/company");
  const sp = await query(props);
  const segments = ["school", "hospital", "office", "hostel", "lab"] as const;
  const SEG: Record<string, string> = { school: "Schools", hospital: "Hospitals", office: "Offices", hostel: "Hostels", lab: "Laboratories" };
  const view = sp.get("view") === "company" ? "company" : "products";
  const seg = sp.get("segment") ?? "";
  const shown = segments.filter((s) => !seg || s === seg);
  const today = new Date();
  // Valid / expiring within 90 days / expired, for licences and certificates
  const validity = (iso: string) => {
    const days = Math.round((new Date(`${iso}T23:59:59+05:30`).getTime() - today.getTime()) / 86_400_000);
    if (days < 0) return { text: "Expired", tone: "bad", days };
    if (days <= 90) return { text: `Expires in ${days} days`, tone: "warn", days };
    return { text: "Valid", tone: "ok", days };
  };
  const dmy = (iso: string) => new Date(`${iso}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const fin = c.financials ?? [];
  const maxTurnover = Math.max(1, ...fin.map((f) => f.turnover_inr));
  const orders = c.past_orders ?? [];
  const ordersValue = orders.reduce((s, o) => s + o.value_inr, 0);
  return (
    <App shell={shell} title="Catalogue" nav="catalogue">
      <div className="head">
        <div>
          <h1>{view === "company" ? "Company profile" : "What we make"}</h1>
          <p>{view === "company" ? "What the eligibility gates, System 1 and the Ask agent check every tender against." : `${kb.products.length} products every tender is matched against.`}</p>
        </div>
        <div className="actions">
        {view === "company" && <Link className="btn primary" href="/company"><Icon name="settings" size={15} />Edit company</Link>}
        <nav className="segmented" aria-label="Catalogue view">
          <Link href="/catalogue" aria-current={view === "products" ? "page" : undefined}><Icon name="package" size={14} />Products <span className="count">{kb.products.length}</span></Link>
          <Link href="/catalogue?view=company" aria-current={view === "company" ? "page" : undefined}><Icon name="building" size={14} />Company profile</Link>
        </nav>
        </div>
      </div>

      {view === "company" && (
        <>
          <div className="notice"><Icon name="alert" /><span><b>{c.name}</b> is demo data with placeholder IDs. <Link className="link" href="/company">Edit the company record and add its documents</Link> before going live.</span></div>

          <section className="stats" aria-label="Key figures">
            <div className="card stat">
              <div className="label"><Icon name="rupee" />Average turnover</div>
              <div className="value">{inr(c.avg_turnover_inr)}</div>
              {fin.length > 0 ? (
                <div className="fybars" aria-label="Turnover by financial year">
                  {fin.map((f, ki) => (
                    <span key={ki} className="fybar" title={`FY${f.fy}: ${inr(f.turnover_inr)}, profit ${inr(f.net_profit_inr)}`}>
                      <i style={css(`height:${Math.max(3, Math.round((f.turnover_inr / maxTurnover) * 22))}px`)} />
                      <small>FY{f.fy.slice(-2)}</small>
                    </span>
                  ))}
                </div>
              ) : <div className="sub">Last three years</div>}
            </div>
            <div className="card stat">
              <div className="label"><Icon name="shield" />Net worth</div>
              <div className="value">{c.net_worth_inr ? inr(c.net_worth_inr) : "–"}</div>
              <div className="sub">{c.bank_solvency_inr ? `Bank solvency ${inr(c.bank_solvency_inr)}` : "Not on file"}</div>
            </div>
            <div className="card stat">
              <div className="label"><Icon name="globe" />Make in India</div>
              <div className="value">{c.make_in_india ? `${c.make_in_india.local_content_pct}%` : "–"}</div>
              <div className="sub">{c.make_in_india ? `${c.make_in_india.class}, local content` : "Not on file"}</div>
            </div>
            <div className="card stat">
              <div className="label"><Icon name="star" />GeM seller rating</div>
              <div className="value">{c.gem ? <>{c.gem.seller_rating}<small> / 5</small></> : "–"}</div>
              <div className="sub">{c.gem ? `${int(c.gem.orders_completed)} orders, vendor assessment ${c.gem.vendor_assessment.toLowerCase()}` : "Not on file"}</div>
            </div>
          </section>

          <div className="cogrid">
            <section className="card">
              <div className="card-head"><div><h2>Company</h2></div></div>
              <div className="card-body">
                <dl className="kv">
                  <div><dt>Legal name</dt><dd>{c.profile?.legal_name ?? c.name}</dd></div>
                  <div><dt>Constitution</dt><dd>{c.profile?.constitution ?? "–"}{c.profile ? `, since ${c.profile.incorporated}` : ""}</dd></div>
                  <div><dt>Headquarters</dt><dd>{c.profile?.headquarters ?? "–"}</dd></div>
                  <div><dt>Manufacturer (OEM)</dt><dd>{c.is_manufacturer ? "Yes" : "No"}</dd></div>
                  <div><dt>MSE (Udyam)</dt><dd>{c.mse_udyam ? `Yes, ${c.mse_category ?? ""}` : "No"}</dd></div>
                  <div><dt>DPIIT startup</dt><dd>{c.startup_dpiit ? "Yes" : "No"}</dd></div>
                  <div><dt>Blacklisted</dt><dd>{c.blacklisted ? "Yes" : "No"}</dd></div>
                  {Object.entries({ udyam: c.udyam_no, ...(c.profile?.ids ?? {}) }).map(([k, v], ki) => (
                    <div key={ki}><dt>{({ udyam: "Udyam", gstin: "GSTIN", pan: "PAN", cin: "CIN", gem_seller_id: "GeM seller ID" } as Record<string, string>)[k] ?? k}</dt><dd className="mono">{v}</dd></div>
                  ))}
                </dl>
              </div>
            </section>
            <section className="card">
              <div className="card-head"><div><h2>Plant and delivery</h2></div></div>
              <div className="card-body">
                <dl className="kv">
                  {c.plant && <div><dt>Plant</dt><dd>{c.plant.location}</dd></div>}
                  {c.plant && <div><dt>Floor area</dt><dd className="mono">{int(c.plant.area_sqft)} sq ft</dd></div>}
                  {c.plant && <div><dt>People and shifts</dt><dd>{c.plant.workforce} people, {c.plant.shifts} shifts</dd></div>}
                  {c.plant && <div><dt>Capacity</dt><dd className="mono">{int(c.plant.monthly_capacity_units)} units a month</dd></div>}
                  {c.plant && <div><dt>Orders at once</dt><dd>Up to {c.plant.max_concurrent_orders}</dd></div>}
                  <div><dt>Delivery</dt><dd>{c.typical_delivery_days} days typical{c.delivery ? `, ${c.delivery.fastest_days} fastest` : ""}</dd></div>
                  {c.delivery && <div><dt>Warranty</dt><dd>{c.delivery.warranty_years} years</dd></div>}
                  {c.delivery && <div><dt>Installation teams</dt><dd>{c.delivery.installation_cities.join(", ")}</dd></div>}
                  <div><dt>Order size we take</dt><dd className="mono">{inr(c.min_order_inr)} – {inr(c.max_order_inr)}</dd></div>
                  {c.commercial && <div><dt>Payment terms</dt><dd>{c.commercial.payment_terms}</dd></div>}
                  {c.commercial && <div><dt>Quote validity</dt><dd>{c.commercial.quote_validity_days} days</dd></div>}
                </dl>
                {c.plant && (
                  <div className="chips-row">
                    {c.plant.equipment.map((e, ki) => <span key={ki} className="tag">{e}</span>)}
                  </div>
                )}
              </div>
            </section>
          </div>

          <section className="card ctable-card">
            <div className="ct-head">
              <div><h2>BIS licences <span className="count-badge">{(c.bis ?? []).length || c.bis_licences.length}</span></h2><p>The BIS gate compares a tender's IS numbers with these.</p></div>
            </div>
            <div className="ct-wrap">
              <table className="ctable">
                <thead><tr><th>Standard</th><th>Product</th><th>Licence</th><th>Valid till</th><th>Status</th></tr></thead>
                <tbody>
                  {(c.bis ?? []).map((b, ki) => {
                    const v = validity(b.valid_till);
                    return (
                      <tr key={ki}>
                        <td className="mono strong">{b.standard}</td>
                        <td>{b.product}</td>
                        <td className="mono muted">{b.licence}</td>
                        <td className="tnum">{dmy(b.valid_till)}</td>
                        <td><span className={`chip ${v.tone}`}>{v.text}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card ctable-card">
            <div className="ct-head"><div><h2>Certifications <span className="count-badge">{(c.certifications ?? []).length}</span></h2></div></div>
            <div className="ct-wrap">
              <table className="ctable">
                <thead><tr><th>Certificate</th><th>Scope</th><th>Valid till</th><th>Status</th></tr></thead>
                <tbody>
                  {(c.certifications ?? []).map((x, ki) => {
                    const v = validity(x.valid_till);
                    return (
                      <tr key={ki}>
                        <td className="strong">{x.name}</td>
                        <td className="muted">{x.scope}</td>
                        <td className="tnum">{dmy(x.valid_till)}</td>
                        <td><span className={`chip ${v.tone}`}>{v.text}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card ctable-card">
            <div className="ct-head">
              <div><h2>Past government orders <span className="count-badge">{orders.length}</span></h2><p>Evidence for "similar work" and past-performance clauses.</p></div>
              <span className="mono ct-total">{inr(ordersValue)}</span>
            </div>
            <div className="ct-wrap">
              <table className="ctable">
                <thead><tr><th>FY</th><th>Buyer</th><th>Items</th><th className="num">Quantity</th><th className="num">Value</th><th>Portal</th><th>Status</th></tr></thead>
                <tbody>
                  {orders.map((o, ki) => (
                    <tr key={ki}>
                      <td className="mono muted">{o.fy}</td>
                      <td className="strong">{o.buyer}</td>
                      <td>{o.items}</td>
                      <td className="num tnum">{int(o.quantity)}</td>
                      <td className="num mono">{inr(o.value_inr)}</td>
                      <td className="muted">{o.portal}</td>
                      <td><span className={`chip ${o.status === "Completed" ? "ok" : "info"}`}>{o.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="cogrid">
            <section className="card">
              <div className="card-head"><div><h2>States served</h2></div></div>
              <div className="card-body chips-row">{c.states_served.map((st, ki) => <span key={ki} className="tag">{st}</span>)}</div>
            </section>
            <section className="card">
              <div className="card-head"><div><h2>Does not make</h2><p>Tenders for these are marked out of scope.</p></div></div>
              <div className="card-body chips-row">{c.does_not_make.map((x, ki) => <span key={ki} className="tag">{x}</span>)}</div>
            </section>
          </div>
        </>
      )}

      {view === "products" && (
      <>
      <nav className="segmented" aria-label="Segments" style={css("margin-bottom:18px")}>
        <Link href="/catalogue" aria-current={!seg ? "page" : undefined}>All <span className="count">{kb.products.length}</span></Link>
        {segments.map((s, ki) => <Link key={ki} href={`/catalogue?segment=${s}`} aria-current={seg === s ? "page" : undefined}>{SEG[s]} <span className="count">{kb.products.filter((p) => p.segment === s).length}</span></Link>)}
      </nav>
      {shown.map((s, ki) => (
        <section key={ki} style={css("margin-bottom:26px")}>
          <h2 style={css("margin-bottom:12px")}>{SEG[s]}</h2>
          <div className="products">
            {kb.products.filter((p) => p.segment === s).map((p) => (
              <div key={p.id} className="card product">
                <ProductStage product={p} />
                <div className="body">
                  <b>{p.name}</b>
                  <span className="faint">{p.category}</span>
                  <div className="tiny muted" style={css("margin-top:8px")}>{p.dimensions_mm.width} × {p.dimensions_mm.depth} × {p.dimensions_mm.height} mm, {p.materials.join(", ")}</div>
                  <div style={css("display:flex;justify-content:space-between;align-items:center;margin-top:10px")}>
                    <span className="mono">{inr(p.unit_price_inr[0])}–{inr(p.unit_price_inr[1])}</span>
                    <span className="tiny faint">{int(p.monthly_capacity)} a month</span>
                  </div>
                  {p.standards.length > 0 && <div className="tiny faint" style={css("margin-top:6px")}>{p.standards.join(", ")}</div>}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      </>
      )}
        <Behaviour name="viewer3d" />
    </App>
  );
}
