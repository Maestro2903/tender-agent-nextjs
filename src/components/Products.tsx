"use client";
/** The product list: a table to compare, or a grid to look at. Every row opens the product's own page. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, ViewTransition } from "react";
import type { Product } from "@/agent/kb";
import { useAct } from "@/lib/act";
import { SEGMENTS } from "@/lib/company-schema";
import { inr, int } from "@/lib/format";
import { Icon } from "./Icon";
import { ListPager, usePages } from "./ListPager";
import { saveCsv } from "@/lib/csv";
import { BulkBar, useTicks } from "./Ticks";
import { Menu } from "./Menu";
import { ProductSheet } from "./ProductSheet";
import { FORWARD, picture } from "@/lib/motion";

type Sort = "name" | "price" | "capacity" | "tenders";
const href = (p: Product) => `/products/${encodeURIComponent(p.id)}`;
export const segmentName = (v: string) => SEGMENTS.find((s) => s.value === v)?.label ?? v;

function Picture({ p }: { p: Product }) {
  return <ViewTransition name={picture(p.id)} default="none" share="picture"><img src={p.image} alt="" loading="lazy" /></ViewTransition>;
}
function Thumb({ p }: { p: Product }) {
  return <span className="thumb">{p.image ? <Picture p={p} /> : <Icon name="package" size={16} />}</span>;
}

export function Products({ products, tenders, viewer, view: first }: { products: Product[]; tenders: Record<string, number>; viewer: boolean; view: "table" | "grid" }) {
  const { remove } = useAct();
  const router = useRouter();
  const [view, setView] = useState(first);
  const [seg, setSeg] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ by: Sort; down: boolean }>({ by: "tenders", down: true });
  const [sheet, setSheet] = useState<{ mode: "add" | "edit" | "copy"; base?: Product } | null>(null);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const value = (p: Product) => (sort.by === "price" ? p.unit_price_inr[0] : sort.by === "capacity" ? p.monthly_capacity : sort.by === "tenders" ? tenders[p.id] ?? 0 : 0);
    return products
      .filter((p) => (!seg || p.segment === seg) && words.every((w) => [p.name, p.category, ...p.keywords, ...p.standards, ...p.materials].join(" ").toLowerCase().includes(w)))
      .sort((a, b) => (sort.by === "name" ? a.name.localeCompare(b.name) * (sort.down ? -1 : 1) : (value(a) - value(b)) * (sort.down ? -1 : 1)) || a.name.localeCompare(b.name));
  }, [products, tenders, seg, q, sort]);
  const { rows: inView, reset, pager } = usePages(shown, 25), ticks = useTicks(inView.map((p) => p.id)), chosen = products.filter((p) => ticks.picked.has(p.id));
  // Loaded when the pointer reaches it, so the page is there at the click and the picture has somewhere to go.
  const ready = (p: Product) => router.prefetch(href(p), { kind: "full" });
  const pick = (v: "table" | "grid") => {
    setView(v);
    document.cookie = `td_products=${v}; path=/; max-age=31536000; samesite=lax`;
  };
  const head = (by: Sort, label: string, num = false) => (
    <th className={num ? "num" : undefined} aria-sort={sort.by === by ? (sort.down ? "descending" : "ascending") : "none"}>
      <button type="button" onClick={() => (reset(), setSort)({ by, down: sort.by === by ? !sort.down : by !== "name" })}>{label}<Icon name={sort.by === by && !sort.down ? "arrowUp" : "arrowDown"} size={12} /></button>
    </th>
  );
  const actions = (p: Product) => !viewer && (
    <Menu label={`Actions for ${p.name}`} items={[
      { label: "Edit", icon: "pencil", run: () => setSheet({ mode: "edit", base: p }) },
      { label: "Duplicate", icon: "copy", run: () => setSheet({ mode: "copy", base: p }) },
      { label: "Delete", icon: "trash", danger: true, run: () => void remove("product", [p.id], p.name) },
    ]} />
  );
  const wanted = (p: Product) => (tenders[p.id] ? <Link transitionTypes={FORWARD} className="wanted" href={`${href(p)}#tenders`} onClick={(e) => e.stopPropagation()}>{tenders[p.id]}</Link> : <span className="faint">0</span>);

  return (
    <>
      <div className="head">
        <div><h1>Products</h1><p>What you make. Tenders are matched and priced from this list.</p></div>
        <div className="actions">
          <a className="btn" href="/api/export/products"><Icon name="download" size={14} />Export</a>
          {!viewer && <button className="btn primary" type="button" onClick={() => setSheet({ mode: "add" })}><Icon name="plus" size={14} />Add product</button>}
        </div>
      </div>
      <div className="boardbar">
          <div className="tabs" role="group" aria-label="Segment">
            {[{ value: "", label: "All" }, ...SEGMENTS].map((s) => <button key={s.value} type="button" aria-pressed={seg === s.value} onClick={() => { setSeg(s.value); reset(); }}>{s.label}<span className="count">{s.value ? products.filter((p) => p.segment === s.value).length : products.length}</span></button>)}
          </div>
          <div className="toolbar"><label className="inputicon"><span className="visually-hidden">Search products</span><Icon name="search" size={15} /><input type="search" value={q} placeholder="Search products" onChange={(e) => { setQ(e.target.value); reset(); }} /></label>
          <div className="pview" role="group" aria-label="View">
            <button type="button" aria-pressed={view === "table"} aria-label="Table" title="Table" onClick={() => pick("table")}><Icon name="list" size={15} /></button>
            <button type="button" aria-pressed={view === "grid"} aria-label="Grid" title="Grid" onClick={() => pick("grid")}><Icon name="grid" size={15} /></button>
          </div></div>
        </div>
        {!shown.length ? (
          <div className="card empty dotted">
            <span className="glyph"><Icon name={products.length ? "search" : "package"} size={20} /></span>
            <h2>{products.length ? "No products match" : "Add your first product"}</h2>
            <p>{products.length ? "Try a shorter word or another segment." : "Until there is one, no tender can be matched or priced."}</p>
            <div className="actions">{products.length ? <button className="btn" type="button" onClick={() => { setQ(""); setSeg(""); }}>Clear filters</button> : !viewer && <button className="btn primary" type="button" onClick={() => setSheet({ mode: "add" })}>Add product</button>}</div>
          </div>
        ) : <section className="card scrollcard">{view === "table" ? (
          <div className="scrollbody">
            <table className="ptable">
              <thead><tr>{ticks.head}{head("name", "Product")}<th>Size, mm</th><th>Standard</th>{head("price", "Unit price", true)}{head("capacity", "Per month", true)}{head("tenders", "Open tenders", true)}{!viewer && <th><span className="visually-hidden">Actions</span></th>}</tr></thead>
              <tbody>{inView.map((p, i) => (
                <tr key={p.id} onPointerEnter={() => ready(p)} onClick={(e) => { if (!(e.target as HTMLElement).closest("a, button, input, [popover]")) router.push(href(p), { transitionTypes: FORWARD }); }}>
                  {ticks.cell(i, p.name)}<td><Link transitionTypes={FORWARD} className="pname" href={href(p)}><Thumb p={p} /><span><b>{p.name}</b><small>{p.category}</small></span></Link></td>
                  <td className="mm">{p.dimensions_mm.width} × {p.dimensions_mm.depth} × {p.dimensions_mm.height}</td>
                  <td>{p.standards[0] ? <>{p.standards[0]}{p.standards.length > 1 && <span className="faint"> +{p.standards.length - 1}</span>}</> : <span className="faint">None</span>}</td>
                  <td className="num">{inr(p.unit_price_inr[0])} to {inr(p.unit_price_inr[1])}</td>
                  <td className="num">{int(p.monthly_capacity)}</td>
                  <td className="num">{wanted(p)}</td>
                  {!viewer && <td className="pact">{actions(p)}</td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : (
          <div className="scrollbody"><ul className="pgrid">{inView.map((p) => (
            <li key={p.id} onPointerEnter={() => ready(p)}>
              <Link transitionTypes={FORWARD} href={href(p)}><span className="pshot">{p.image ? <Picture p={p} /> : <Icon name="package" size={26} />}</span><b>{p.name}</b><small>{inr(p.unit_price_inr[0])} to {inr(p.unit_price_inr[1])}{tenders[p.id] ? `, ${tenders[p.id]} open tender${tenders[p.id] === 1 ? "" : "s"}` : ""}</small></Link>
              {actions(p)}
            </li>
          ))}</ul></div>
        )}
        <ListPager {...pager} noun="products" />
      </section>}
      <BulkBar ticks={ticks} count={chosen.length}>
        <button type="button" onClick={() => saveCsv("products", ["Name", "Category", "Width (mm)", "Depth (mm)", "Height (mm)", "Standards", "Lowest price (INR)", "Highest price (INR)", "A month", "Open tenders"], chosen.map((p) => [p.name, p.category, p.dimensions_mm.width, p.dimensions_mm.depth, p.dimensions_mm.height, p.standards.join("; "), p.unit_price_inr[0], p.unit_price_inr[1], p.monthly_capacity, tenders[p.id] ?? 0]))}><Icon name="download" size={14} />Export</button>
        {!viewer && <button type="button" className="danger" onClick={() => void remove("product", chosen.map((p) => p.id), chosen.length === 1 ? chosen[0].name : `${chosen.length} products`, ticks.clear)}><Icon name="trash" size={14} />Delete</button>}
      </BulkBar>
      {sheet && <ProductSheet key={`${sheet.mode}${sheet.base?.id ?? ""}`} mode={sheet.mode} base={sheet.base} segment={seg} close={() => setSheet(null)} />}
    </>
  );
}
