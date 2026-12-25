/** Settings, History: who changed what, newest first. */
import Form from "next/form";
import Link from "next/link";
import { fmtIst } from "@/lib/format";
import type { HistoryView } from "@/lib/views";
import { Icon } from "./Icon";
import { Pager } from "./Pager";

export function History({ rows, total, page, size, by, area, names, areas }: HistoryView) {
  const href = (patch: Record<string, string>) => `/settings/history?${new URLSearchParams(Object.entries({ by, area, size: size === 20 ? "" : String(size), page: page > 1 ? String(page) : "", ...patch }).filter(([, v]) => v))}`;
  return (
    <section className="sp-card histcard">
      <Form action="" className="histfilter" data-autosubmit>
        {size !== 20 && <input type="hidden" name="size" value={size} />}
        <label>Person<select name="by" defaultValue={by} key={`b${by}`}><option value="">Everyone</option>{names.map((n) => <option key={n} translate="no">{n}</option>)}</select></label>
        <label>Kind<select name="area" defaultValue={area} key={`a${area}`}><option value="">Everything</option>{areas.map((n) => <option key={n}>{n}</option>)}</select></label>
      </Form>
      {rows.length ? <ul className="hist">{rows.map((r) => {
        const head = <><span className="hist-what"><b>{r.what}</b><small>{r.ref_no ? `${r.area}, ` : r.area}{r.ref_no && <span className="mono">{r.ref_no}</span>}</small></span><span className="hist-who"><b translate="no">{r.by}</b><small>{fmtIst(r.at, { year: true })}</small></span></>;
        return (
          <li key={r.id}>{r.diff.length || r.tender_id ? (
            <details><summary><Icon name="chevronRight" size={14} />{head}</summary><div>
              {r.diff.length > 0 && <dl>{r.diff.map((d, i) => <div key={i}><dt>{d.k}</dt><dd>{d.from && <del>{d.from}</del>}{d.from && d.to && <Icon name="chevronRight" size={12} />}{d.to && <ins>{d.to}</ins>}</dd></div>)}</dl>}
              {r.tender_id && r.ref_no && <Link className="link" href={`/tenders/${encodeURIComponent(r.tender_id)}`}>Open the tender</Link>}
            </div></details>
          ) : <div className="hist-row"><i />{head}</div>}</li>
        );
      })}</ul> : <p className="rolenone">{by || area ? "Nothing matches these filters." : "Nothing yet. Changes are written down from now on."}</p>}
      <Pager page={page} size={size} total={total} sizes={[20, 50, 100]} noun="changes" href={href} keep={{ by, area }} />
    </section>
  );
}
