import Link from "next/link";
import { App } from "../../components/App";
import { Behaviour } from "../../components/Behaviour";
import { EditRows } from "../../components/EditRows";
import { Flash } from "../../components/Flash";
import { Icon } from "../../components/Icon";
import type { Column } from "../../components/EditRows";
import { DOC_KINDS } from "../../agent/labels";
import { fileSize, fmtIst, inr, since } from "../../lib/format";
import type { CompanyView } from "../../lib/views";
import { load } from "../../web/backend";
import { query, type PageProps } from "../../web/page";

const SECTIONS = [
  { id: "identity", label: "Identity", icon: "building" },
  { id: "finance", label: "Finances", icon: "rupee" },
  { id: "compliance", label: "Compliance", icon: "shield" },
  { id: "licences", label: "BIS licences", icon: "check" },
  { id: "certs", label: "Certificates", icon: "star" },
  { id: "orders", label: "Past orders", icon: "layers" },
  { id: "plant", label: "Plant and delivery", icon: "package" },
  { id: "scope", label: "Scope", icon: "globe" },
  { id: "documents", label: "Documents", icon: "file" },
] as const;
const SEGMENTS = ["school", "hospital", "office", "hostel", "lab"];
const FINANCIALS: Column[] = [
  { f: "fy", head: "Financial year", placeholder: "2025-26" },
  { f: "turnover_inr", head: "Turnover (₹)", type: "number" },
  { f: "net_profit_inr", head: "Net profit (₹)", type: "number" },
];
const BIS: Column[] = [
  { f: "standard", head: "Standard", placeholder: "IS 17634:2022", className: "mono" },
  { f: "product", head: "Product" },
  { f: "licence", head: "Licence no.", className: "mono" },
  { f: "valid_till", head: "Valid till", type: "date" },
];
const CERTIFICATES: Column[] = [
  { f: "name", head: "Certificate", placeholder: "ISO 9001:2015" },
  { f: "scope", head: "Scope" },
  { f: "valid_till", head: "Valid till", type: "date" },
];
const ORDERS: Column[] = [
  { f: "fy", head: "FY", placeholder: "2025-26", className: "w-fy" },
  { f: "buyer", head: "Buyer" },
  { f: "items", head: "Items" },
  { f: "segment", head: "Segment", options: SEGMENTS },
  { f: "quantity", head: "Quantity", type: "number" },
  { f: "value_inr", head: "Value (₹)", type: "number" },
  { f: "portal", head: "Portal", blank: "GeM" },
  { f: "status", head: "Status", options: ["Completed", "In delivery", "Awarded"] },
];

export default async function Page(props: PageProps) {
  const { shell, company: c, updated, docs } = await load<CompanyView>("/company");
  const sp = await query(props);
  const uploaded = Number(sp.get("uploaded") ?? 0);
  const docError = sp.get("docerror");
  const deleted = sp.get("deleted");
  const ids: Record<string, string> = { gstin: "", pan: "", cin: "", gem_seller_id: "", ...(c.profile?.ids ?? {}) };
  const today = Date.now();
  const expiringSoon = [...(c.bis ?? []), ...(c.certifications ?? [])].filter((x) => {
    const d = new Date(`${x.valid_till}T23:59:59+05:30`).getTime() - today;
    return d < 90 * 86_400_000;
  }).length;
  return (
    <App shell={shell} title="Company" nav="company">
      <div className="head">
        <div>
          <h1>Company</h1>
          <p>{updated ? `Saved by ${updated.by || "someone"} ${since(updated.at)}.` : "The starting record. Edit it and save to make it yours."} Every tender is checked against this record, and the Ask agent reads it and the documents below.</p>
        </div>
        <div className="actions">
          <Link className="btn" href="/catalogue?view=company"><Icon name="building" size={15} />View profile</Link>
        </div>
      </div>
      {uploaded > 0 && <Flash title={`${uploaded} document${uploaded === 1 ? "" : "s"} added`} text="Their text is split into passages the Ask agent can search." />}
      {deleted && <Flash title="Document removed" tone="info" />}
      {docError && <div className="notice bad" role="alert"><Icon name="alert" />{docError === "none" ? "Choose at least one file to upload." : docError}</div>}
      {expiringSoon > 0 && <div className="notice warn"><Icon name="clock" /><span>{expiringSoon} licence{expiringSoon === 1 ? "" : "s"} or certificate{expiringSoon === 1 ? "" : "s"} expire within 90 days. Renew them and update the dates below.</span></div>}

      <div className="setpage">
        <nav className="setnav" aria-label="Company sections">
          {SECTIONS.map((x, ki) => <a key={ki} href={`#${x.id}`} data-setnav={x.id}><Icon name={x.icon} size={15} />{x.label}</a>)}
        </nav>

        <div className="setform">
          <form className="setform" data-company data-local data-base={JSON.stringify(c)}>
            <section className="sset" id="identity">
              <h2>Identity</h2>
              <p className="sset-sub">Shown to the agent as who "we" are.</p>
              <div className="scard">
                <div className="srow"><div className="srow-l"><label htmlFor="c-name">Short name</label><span className="shint">Used across the app</span></div><div className="srow-r"><input id="c-name" data-k="name" defaultValue={c.name} required /></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-legal">Legal name</label></div><div className="srow-r"><input id="c-legal" data-k="profile.legal_name" defaultValue={c.profile?.legal_name ?? ""} /></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-const">Constitution</label><span className="shint">Private limited, partnership, proprietorship…</span></div><div className="srow-r split"><input id="c-const" data-k="profile.constitution" defaultValue={c.profile?.constitution ?? ""} /><input aria-label="Year incorporated" data-k="profile.incorporated" data-type="number" defaultValue={c.profile?.incorporated ?? ""} placeholder="Year" inputMode="numeric" /></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-hq">Headquarters</label></div><div className="srow-r"><input id="c-hq" data-k="profile.headquarters" defaultValue={c.profile?.headquarters ?? ""} /></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-years">Years in business</label><span className="shint">The experience gate compares this</span></div><div className="srow-r end"><span className="unit"><input id="c-years" data-k="years_in_business" data-type="number" defaultValue={c.years_in_business} className="w-xs" inputMode="numeric" /><span>years</span></span></div></div>
                <div className="srow"><div className="srow-l"><span className="slabel">Registration numbers</span><span className="shint">GSTIN, PAN, CIN and GeM seller ID</span></div>
                  <div className="srow-r idgrid">
                    {Object.entries(ids).map(([k, v], ki) => (
                      <label key={ki} className="mini"><span>{({ gstin: "GSTIN", pan: "PAN", cin: "CIN", gem_seller_id: "GeM seller ID" } as Record<string, string>)[k] ?? k}</span><input data-k={`profile.ids.${k}`} defaultValue={v} className="mono" /></label>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            <section className="sset" id="finance">
              <h2>Finances</h2>
              <p className="sset-sub">The turnover gate uses the average of the last three years, worked out from the table.</p>
              <div className="scard">
                <div className="srow block">
                  <div className="srow-l"><span className="slabel">Turnover by financial year</span><span className="shint">Amounts in rupees</span></div>
                  <EditRows name="financials" columns={FINANCIALS} rows={c.financials ?? []} add="Add a year" remove="Remove this row" />
                  <p className="shint" data-avg>Average of the last three years: <b className="mono">{inr(c.avg_turnover_inr)}</b></p>
                </div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-nw">Net worth</label></div><div className="srow-r end"><span className="unit"><input id="c-nw" data-k="net_worth_inr" data-type="number" defaultValue={c.net_worth_inr ?? ""} className="w-md num" inputMode="numeric" /><span>₹</span></span></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-sol">Bank solvency</label></div><div className="srow-r end"><span className="unit"><input id="c-sol" data-k="bank_solvency_inr" data-type="number" defaultValue={c.bank_solvency_inr ?? ""} className="w-md num" inputMode="numeric" /><span>₹</span></span></div></div>
              </div>
            </section>

            <section className="sset" id="compliance">
              <h2>Compliance</h2>
              <p className="sset-sub">Decides EMD exemptions, purchase preference and blacklisting checks.</p>
              <div className="scard">
                <div className="srow"><div className="srow-l"><label className="switch"><input type="checkbox" data-k="is_manufacturer" data-type="bool" defaultChecked={c.is_manufacturer} /><span className="slabel">Manufacturer (OEM)</span></label></div><div className="srow-r"><span className="shint">Off means a trader or reseller</span></div></div>
                <div className="srow"><div className="srow-l"><label className="switch"><input type="checkbox" data-k="mse_udyam" data-type="bool" defaultChecked={c.mse_udyam} /><span className="slabel">MSE with Udyam registration</span></label></div><div className="srow-r split"><input aria-label="Udyam number" data-k="udyam_no" defaultValue={c.udyam_no} className="mono" placeholder="UDYAM-XX-00-0000000" /><select defaultValue={c.mse_category} aria-label="MSE category" data-k="mse_category">{["Micro", "Small", "Medium"].map((m, ki) => <option key={ki}>{m}</option>)}</select></div></div>
                <div className="srow"><div className="srow-l"><label className="switch"><input type="checkbox" data-k="startup_dpiit" data-type="bool" defaultChecked={c.startup_dpiit} /><span className="slabel">DPIIT-recognised startup</span></label></div><div className="srow-r" /></div>
                <div className="srow"><div className="srow-l"><label className="switch"><input type="checkbox" data-k="blacklisted" data-type="bool" defaultChecked={c.blacklisted} /><span className="slabel">Blacklisted or debarred</span></label></div><div className="srow-r"><span className="shint">Any active debarment by a government buyer</span></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-mii">Make in India</label><span className="shint">Class and local content</span></div><div className="srow-r split"><select defaultValue={c.make_in_india?.class} id="c-mii" data-k="make_in_india.class">{["Class-I local supplier", "Class-II local supplier", "Non-local supplier"].map((m, ki) => <option key={ki}>{m}</option>)}</select><span className="unit"><input aria-label="Local content" data-k="make_in_india.local_content_pct" data-type="number" defaultValue={c.make_in_india?.local_content_pct ?? ""} className="w-xs" inputMode="numeric" /><span>%</span></span></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-gem">GeM seller rating</label><span className="shint">Rating, vendor assessment, orders completed</span></div><div className="srow-r gemgrid"><input id="c-gem" data-k="gem.seller_rating" data-type="number" defaultValue={c.gem?.seller_rating ?? ""} step="0.1" inputMode="decimal" aria-label="Rating out of 5" /><input data-k="gem.vendor_assessment" defaultValue={c.gem?.vendor_assessment ?? ""} aria-label="Vendor assessment" /><input data-k="gem.orders_completed" data-type="number" defaultValue={c.gem?.orders_completed ?? ""} inputMode="numeric" aria-label="Orders completed" /></div></div>
              </div>
            </section>

            <section className="sset" id="licences">
              <h2>BIS licences</h2>
              <p className="sset-sub">The BIS gate compares a tender's IS numbers with these. Expiry dates drive the renewal warning.</p>
              <div className="scard">
                <div className="srow block">
                  <EditRows name="bis" columns={BIS} rows={c.bis ?? []} add="Add a licence" remove="Remove this licence" />
                </div>
              </div>
            </section>

            <section className="sset" id="certs">
              <h2>Certificates</h2>
              <p className="sset-sub">ISO and other certificates a tender may ask for.</p>
              <div className="scard">
                <div className="srow block">
                  <EditRows name="certifications" columns={CERTIFICATES} rows={c.certifications ?? []} add="Add a certificate" remove="Remove this certificate" />
                </div>
              </div>
            </section>

            <section className="sset" id="orders">
              <h2>Past orders</h2>
              <p className="sset-sub">Evidence for "similar work" and past-performance clauses. System 1 sees the orders in our segments.</p>
              <div className="scard">
                <div className="srow block">
                  <EditRows name="past_orders" columns={ORDERS} rows={c.past_orders ?? []} add="Add an order" remove="Remove this order" wide />
                </div>
              </div>
            </section>

            <section className="sset" id="plant">
              <h2>Plant and delivery</h2>
              <p className="sset-sub">Capacity and delivery decide whether a quantity and a deadline are realistic.</p>
              <div className="scard">
                <div className="srow"><div className="srow-l"><label htmlFor="c-loc">Plant location</label></div><div className="srow-r"><input id="c-loc" data-k="plant.location" defaultValue={c.plant?.location ?? ""} /></div></div>
                <div className="srow"><div className="srow-l"><span className="slabel">Plant size</span><span className="shint">Floor area, people, shifts</span></div><div className="srow-r gemgrid"><input data-k="plant.area_sqft" data-type="number" defaultValue={c.plant?.area_sqft ?? ""} aria-label="Floor area in square feet" placeholder="sq ft" inputMode="numeric" /><input data-k="plant.workforce" data-type="number" defaultValue={c.plant?.workforce ?? ""} aria-label="People" placeholder="people" inputMode="numeric" /><input data-k="plant.shifts" data-type="number" defaultValue={c.plant?.shifts ?? ""} aria-label="Shifts" placeholder="shifts" inputMode="numeric" /></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-cap">Capacity</label><span className="shint">Units a month across all products, and orders at once</span></div><div className="srow-r split"><input id="c-cap" data-k="plant.monthly_capacity_units" data-type="number" defaultValue={c.plant?.monthly_capacity_units ?? ""} inputMode="numeric" /><input aria-label="Orders at once" data-k="plant.max_concurrent_orders" data-type="number" defaultValue={c.plant?.max_concurrent_orders ?? ""} inputMode="numeric" /></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-eq">Equipment</label><span className="shint">One per line</span></div><div className="srow-r"><textarea id="c-eq" data-k="plant.equipment" data-type="lines" rows={4} defaultValue={(c.plant?.equipment ?? []).join("\n")} /></div></div>
                <div className="srow"><div className="srow-l"><span className="slabel">Delivery</span><span className="shint">Typical and fastest, in days; warranty in years</span></div><div className="srow-r gemgrid"><input data-k="typical_delivery_days" data-type="number" defaultValue={c.typical_delivery_days} aria-label="Typical delivery days" inputMode="numeric" /><input data-k="delivery.fastest_days" data-type="number" defaultValue={c.delivery?.fastest_days ?? ""} aria-label="Fastest delivery days" inputMode="numeric" /><input data-k="delivery.warranty_years" data-type="number" defaultValue={c.delivery?.warranty_years ?? ""} aria-label="Warranty years" inputMode="numeric" /></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-cities">Installation teams</label><span className="shint">Cities, comma-separated</span></div><div className="srow-r"><input id="c-cities" data-k="delivery.installation_cities" data-type="list" defaultValue={(c.delivery?.installation_cities ?? []).join(", ")} /></div></div>
                <div className="srow"><div className="srow-l"><span className="slabel">Order size we take</span><span className="shint">Smallest and largest, in rupees</span></div><div className="srow-r split"><input data-k="min_order_inr" data-type="number" defaultValue={c.min_order_inr} aria-label="Smallest order" inputMode="numeric" /><input data-k="max_order_inr" data-type="number" defaultValue={c.max_order_inr} aria-label="Largest order" inputMode="numeric" /></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-pay">Payment terms</label></div><div className="srow-r"><input id="c-pay" data-k="commercial.payment_terms" defaultValue={c.commercial?.payment_terms ?? ""} /></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-qv">Quote validity</label></div><div className="srow-r end"><span className="unit"><input id="c-qv" data-k="commercial.quote_validity_days" data-type="number" defaultValue={c.commercial?.quote_validity_days ?? ""} className="w-xs" inputMode="numeric" /><span>days</span></span></div></div>
              </div>
            </section>

            <section className="sset" id="scope">
              <h2>Scope</h2>
              <p className="sset-sub">Where we deliver and what we never make. Tenders outside these are flagged.</p>
              <div className="scard">
                <div className="srow"><div className="srow-l"><label htmlFor="c-states">States served</label><span className="shint">Comma-separated</span></div><div className="srow-r"><textarea id="c-states" data-k="states_served" data-type="list" rows={2} defaultValue={c.states_served.join(", ")} /></div></div>
                <div className="srow"><div className="srow-l"><span className="slabel">Segments</span></div><div className="srow-r"><div className="days segs" role="group" aria-label="Segments">{SEGMENTS.map((s, ki) => <label key={ki}><input type="checkbox" data-seg value={s} defaultChecked={c.segments.includes(s)} />{s}</label>)}</div></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-dnm">Does not make</label><span className="shint">Comma-separated</span></div><div className="srow-r"><input id="c-dnm" data-k="does_not_make" data-type="list" defaultValue={c.does_not_make.join(", ")} /></div></div>
                <div className="srow"><div className="srow-l"><label htmlFor="c-iso">ISO certificates</label><span className="shint">Short names, comma-separated</span></div><div className="srow-r"><input id="c-iso" data-k="iso" data-type="list" defaultValue={c.iso.join(", ")} /></div></div>
              </div>
            </section>

            <div className="setbar" data-setbar>
              <span className="setbar-msg" data-dirty-msg>All changes saved</span>
              <button className="btn ghost" type="button" data-cancel hidden>Cancel</button>
              <button className="btn primary" type="submit" data-save disabled><span className="spin" aria-hidden="true"></span>Save company</button>
            </div>
          </form>

          <section className="sset" id="documents">
            <h2>Documents <span className="count-badge">{docs.length}</span></h2>
            <p className="sset-sub">Brochures, certificates, work orders, financial statements. Their text is split into passages the Ask agent searches when you ask whether we qualify.</p>
            <div className="scard">
              <form className="srow block upload" method="post" action="/api/company/docs" encType="multipart/form-data">
                <label className="dropzone" htmlFor="docfiles" data-drop>
                  <Icon name="upload" size={20} />
                  <b>Drop files here or choose them</b>
                  <span className="shint">PDF, TXT, MD or CSV, up to 20 MB each, 10 at a time</span>
                  <input id="docfiles" name="files" type="file" multiple accept=".pdf,.txt,.md,.csv,application/pdf,text/plain,text/markdown,text/csv" />
                  <span className="shint" data-picked></span>
                </label>
                <div className="upload-row">
                  <label htmlFor="dockind" className="small muted">Kind</label>
                  <select id="dockind" name="kind">{Object.entries(DOC_KINDS).map(([k, v], ki) => <option key={ki} value={k}>{v}</option>)}</select>
                  <button className="btn primary" type="submit"><span className="spin" aria-hidden="true"></span><Icon name="upload" size={14} />Upload</button>
                </div>
              </form>
              {docs.length > 0 && (
                <div className="srow block">
                  <table className="ctable">
                    <thead><tr><th>Document</th><th>Kind</th><th className="num">Pages</th><th className="num">Passages</th><th>Added</th><th aria-label="Actions" /></tr></thead>
                    <tbody>
                      {docs.map((d, ki) => (
                        <tr key={ki}>
                          <td><a className="docname" href={`/company/docs/${d.id}`} target="_blank" rel="noopener"><span className="fileglyph">{d.mime === "application/pdf" ? "PDF" : "TXT"}</span><span><b>{d.name}</b><span className="tiny faint">{fileSize(d.bytes)}{d.scanned ? `, ${d.scanned} scanned page${d.scanned === 1 ? "" : "s"} without text` : ""}</span></span></a></td>
                          <td><span className="chip">{DOC_KINDS[d.kind] ?? d.kind}</span></td>
                          <td className="num tnum">{d.pages}</td>
                          <td className="num tnum">{d.passageCount ?? 0}</td>
                          <td className="muted" title={fmtIst(d.created_at)}>{since(d.created_at)}{d.created_by ? `, ${d.created_by}` : ""}</td>
                          <td className="num">
                            <form method="post" action="/api/company/docs/delete" data-confirm={`Remove ${d.name}? The agent will stop using it.`}>
                              <input type="hidden" name="id" value={d.id} />
                              <button className="iconbtn" type="submit" aria-label={`Remove ${d.name}`} title="Remove"><Icon name="x" size={14} /></button>
                            </form>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

        <Behaviour name="company" />
    </App>
  );
}
