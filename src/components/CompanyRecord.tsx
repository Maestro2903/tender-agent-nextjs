"use client";
/**
 * The company record. Each section reads as a page and is edited on its own, says what it still needs, and a
 * missing value is a button that opens its box. Lists (licences, orders) add, copy, paste and delete rows.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { DOC_KINDS } from "@/agent/labels";
import type { Proposal } from "@/agent/kb/extract";
import type { ClientProfile } from "@/agent/kb";
import type { CompanyDoc } from "@/agent/kb/company";
import { useAct } from "@/lib/act";
import { COMPANY, getPath, isEmpty, isGstin, missing, placeholder, type Field, type Section } from "@/lib/company-schema";
import { fileSize, inr, since } from "@/lib/format";
import { guardLeaving } from "@/lib/leave-guard";
import { parseRows } from "@/lib/paste-rows";
import { toast } from "@/lib/toast";
import { FieldForm, type Values } from "./FieldForm";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { Sheet } from "./Sheet";

type Row = Record<string, unknown>;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const valuesOf = (fields: Field[], from: unknown): Values => Object.fromEntries(fields.map((f) => [f.k, placeholder(getPath(from, f.k)) ? "" : f.type === "number" || f.type === "rupees" ? getPath(from, f.k) || null : getPath(from, f.k)]));
const dmy = (iso: string) => new Date(`${iso}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

function show(f: Field, v: unknown): string {
  if (f.type === "rupees") return inr(Number(v)) || "₹0";
  if (f.type === "date") return dmy(String(v));
  if (f.type === "number") return `${f.k.endsWith("incorporated") ? v : new Intl.NumberFormat("en-IN").format(Number(v))}${f.unit ? (f.unit === "%" ? "%" : ` ${f.unit}`) : ""}`;
  if (f.type === "select") return (f.options ?? []).map((o) => (typeof o === "string" ? { value: o, label: o } : o)).find((o) => o.value === v)?.label ?? String(v);
  return String(v);
}

function Validity({ iso }: { iso: string }) {
  const days = Math.round((new Date(`${iso}T23:59:59+05:30`).getTime() - Date.now()) / 86_400_000);
  const [text, tone] = days < 0 ? ["Expired", "bad"] : days <= 90 ? [`${days} days left`, "warn"] : ["Valid", "ok"];
  return <span className={`pill ${tone}`} suppressHydrationWarning>{text}</span>;
}

/** The state is in the first two digits of a GSTIN and the PAN is inside it: nobody should type it twice. */
const fromGstin = (k: string, v: unknown, all: Values): Values => (k === "profile.ids.gstin" && isGstin(String(v)) && !all["profile.ids.pan"] ? { "profile.ids.pan": String(v).slice(2, 12) } : {});
const fromYear = (k: string, v: unknown): Values => (k === "profile.incorporated" && Number(v) >= 1850 && Number(v) <= new Date().getFullYear() ? { years_in_business: new Date().getFullYear() - Number(v) } : {});

export function CompanyRecord({ company, docs, viewer }: { company: ClientProfile; docs: CompanyDoc[]; viewer: boolean }) {
  const { act, remove, busy } = useAct();
  const [open, setOpen] = useState<{ id: string; focus?: string } | null>(null);
  const [row, setRow] = useState<{ section: Section; index: number | null; from?: Row } | null>(null);
  const [pasting, setPasting] = useState<Section | null>(null);
  const [reading, setReading] = useState(false);
  const [doc, setDoc] = useState<CompanyDoc | null>(null);
  const [at, setAt] = useState(COMPANY[0].id);
  const dirty = useRef(false);
  const needs = useMemo(() => new Map(COMPANY.map((s) => [s.id, missing(s, company)])), [company]);
  const complete = [...needs.values()].filter((n) => !n.length).length;

  useEffect(() => guardLeaving(() => dirty.current, "Leave without saving this section?"), []);
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setAt(e.target.id)), { rootMargin: "-15% 0px -75% 0px" });
    document.querySelectorAll(".csec").forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  const save = async (set: Values, said: string) => {
    if (!Object.keys(set).length) return true;
    const ok = !!(await act("PATCH", "/api/company", { set }));
    if (ok) toast(said, { text: "The next run and every answer use it." });
    return ok;
  };
  const rowsOf = (s: Section) => (getPath(company, s.records!.key) as Row[] | undefined) ?? [];
  const saveRows = (s: Section, rows: Row[], said: string) => save({ [s.records!.key]: rows }, said);
  const removeRow = async (s: Section, i: number) => {
    const before = rowsOf(s);
    if (!(await act("PATCH", "/api/company", { set: { [s.records!.key]: before.filter((_, x) => x !== i) } }))) return;
    toast(`${cap(s.records!.one)} deleted`, { ms: 8000, action: { label: "Undo", run: () => void saveRows(s, before, `${cap(s.records!.one)} restored`) } });
  };
  const edit = async (id: string, focus?: string) => {
    if (dirty.current) return toast("Save or cancel the section you are editing first", { tone: "warn" });
    setOpen({ id, focus });
  };
  const next = COMPANY.find((s) => needs.get(s.id)!.length);

  return (
    <>
      <div className="setpage crec">
        <nav className="setnav" aria-label="Company sections">
          <div className="cprog">
            <span><b>{complete}</b> of {COMPANY.length} sections complete</span>
            <i role="progressbar" aria-label="Company profile" aria-valuemin={0} aria-valuemax={COMPANY.length} aria-valuenow={complete}><i style={{ width: `${(complete / COMPANY.length) * 100}%` }} /></i>
          </div>
          {COMPANY.map((s) => {
            const n = needs.get(s.id)!;
            return <a key={s.id} href={`#${s.id}`} aria-current={at === s.id || undefined}><span className={`cdot ${n.length ? "todo" : "done"}`} title={n.length ? `Needs ${n.join(", ").toLowerCase()}` : "Complete"}>{!n.length && <Icon name="check" size={10} />}</span>{s.label}{n.length > 0 && <small>{n.length}</small>}</a>;
          })}
          <a href="#documents" aria-current={at === "documents" || undefined}><span className="cdot plain"><Icon name="file" size={13} /></span>Documents<small className="quiet">{docs.length}</small></a>
        </nav>

        <div className="csecs">
          {!viewer && (
            <div className="cfill">
              <Icon name="sparkle" size={18} />
              <div><b>Fill this in from a document</b><span>GST or Udyam certificate, BIS licence, balance sheet, work order. You check each value before it is saved.</span></div>
              <button className="btn" type="button" onClick={() => setReading(true)}><Icon name="upload" size={14} />Choose a file</button>
              {next && <button className="btn ghost" type="button" onClick={() => {
                document.getElementById(next.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
                if (next.fields?.some((f) => f.required && isEmpty(f, getPath(company, f.k)))) void edit(next.id, next.fields.find((f) => f.required && isEmpty(f, getPath(company, f.k)))!.k);
                else setRow({ section: next, index: null });
              }}>Next missing: {next.label}</button>}
            </div>
          )}

          {COMPANY.map((s) => {
            const editing = open?.id === s.id;
            const n = needs.get(s.id)!;
            const rows = s.records ? rowsOf(s) : [];
            return (
              <section key={s.id} id={s.id} className="card csec">
                <header>
                  <div><h2>{s.label}{n.length > 0 && <span className="pill warn">{n.length} missing</span>}</h2><p>{s.about}</p></div>
                  {!viewer && !editing && (
                    <div className="csec-act">
                      {s.records && <>
                        <button className="btn sm" type="button" onClick={() => setPasting(s)}><Icon name="clipboard" size={13} />Paste rows</button>
                        <button className="btn sm" type="button" onClick={() => setRow({ section: s, index: null })}><Icon name="plus" size={13} />Add {s.records.one}</button>
                      </>}
                      {s.fields && <button className="btn sm" type="button" onClick={() => void edit(s.id)}><Icon name="pencil" size={13} />Edit</button>}
                    </div>
                  )}
                </header>

                {s.fields && (editing ? (
                  <FieldForm
                    fields={s.fields}
                    values={valuesOf(s.fields, company)}
                    focus={open.focus}
                    busy={busy}
                    label="Save"
                    onDirty={(d) => (dirty.current = d)}
                    derive={(k, v, all) => ({ ...fromGstin(k, v, all), ...fromYear(k, v) })}
                    cancel={() => {
                      dirty.current = false;
                      setOpen(null);
                    }}
                    save={async (set) => {
                      const ok = await save(set, `${s.label} saved`);
                      if (ok) setOpen(null);
                      return ok;
                    }}
                  />
                ) : (
                  <dl className="cvals">
                    {s.fields.filter((f) => !(f.k === "udyam_no" || f.k === "mse_category") || company.mse_udyam).map((f) => {
                      const v = getPath(company, f.k);
                      const none = isEmpty(f, v) || (v === 0 && f.type !== "switch");
                      return (
                        <div key={f.k} className={f.type === "tags" || f.type === "choices" ? "full" : undefined}>
                          <dt>{f.label}</dt>
                          <dd>
                            {f.type === "switch" ? <span className={`yesno${v ? " yes" : ""}`}><Icon name={v ? "check" : "x"} size={13} />{v ? "Yes" : "No"}</span>
                              : none ? (viewer ? <span className="faint">Not added</span> : <button type="button" className={`addval${f.required ? " need" : ""}`} onClick={() => void edit(s.id, f.k)}><Icon name="plus" size={12} />Add{f.required ? "" : " (optional)"}</button>)
                              : f.type === "tags" || f.type === "choices" ? <span className="cchips">{(v as string[]).map((x) => <span key={x}>{f.type === "choices" ? show({ ...f, type: "select" }, x) : x}</span>)}</span>
                              : show(f, v)}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                ))}

                {s.records && (rows.length ? (
                  <div className="crows">
                    <table className="cards">
                      <thead><tr>{s.records.fields.map((f) => <th key={f.k} className={f.type === "number" || f.type === "rupees" ? "num" : undefined}>{f.label}</th>)}{!viewer && <th aria-label="Actions" />}</tr></thead>
                      <tbody>
                        {rows.map((r, i) => (
                          <tr key={i} onDoubleClick={() => !viewer && setRow({ section: s, index: i })}>
                            {s.records!.fields.map((f, x) => (
                              <td key={f.k} data-label={x ? f.label : undefined} className={f.type === "number" || f.type === "rupees" ? "num" : x === 0 ? "strong" : undefined}>
                                {f.type === "date" && r[f.k] ? <span className="cdate">{dmy(String(r[f.k]))}<Validity iso={String(r[f.k])} /></span> : f.k === "status" && r[f.k] ? <span className={`pill ${r[f.k] === "Completed" ? "ok" : "info"}`}>{String(r[f.k])}</span> : r[f.k] ? show(f, r[f.k]) : <span className="faint">–</span>}
                              </td>
                            ))}
                            {!viewer && (
                              <td className="rowmenu"><Menu label={`Actions for ${String(r[s.records!.fields[0].k])}`} items={[
                                { label: "Edit", icon: "pencil", run: () => setRow({ section: s, index: i }) },
                                { label: "Duplicate", icon: "copy", run: () => setRow({ section: s, index: null, from: r }) },
                                { label: "Delete", icon: "trash", danger: true, run: () => void removeRow(s, i) },
                              ]} /></td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                      {s.id === "finance" && <tfoot><tr><td>Average, latest three</td><td className="num" data-label="Turnover">{inr(company.avg_turnover_inr)}</td><td colSpan={2} /></tr></tfoot>}
                    </table>
                  </div>
                ) : <p className="cnone">{s.records.empty}</p>)}
              </section>
            );
          })}

          <Documents docs={docs} viewer={viewer} edit={setDoc} remove={(d) => void remove("document", [d.id], "Document")} />
        </div>
      </div>

      {row && (() => {
        const { section: s, index, from } = row;
        const rows = rowsOf(s);
        const start = from ?? (index === null ? {} : rows[index]);
        return (
          <Sheet side={s.records!.fields.length > 5} title={index === null ? `Add ${/^[aeiou]/.test(s.records!.one) ? "an" : "a"} ${s.records!.one}` : `Edit ${s.records!.one}`} about={s.about} close={() => setRow(null)} dirty={() => dirty.current}>
            <FieldForm
              fields={s.records!.fields}
              values={valuesOf(s.records!.fields, start)}
              busy={busy}
              label={index === null ? `Add ${s.records!.one}` : "Save"}
              onDirty={(d) => (dirty.current = d)}
              cancel={() => {
                dirty.current = false;
                setRow(null);
              }}
              save={async (_, all) => {
                const clean = Object.fromEntries(s.records!.fields.map((f) => [f.k, all[f.k] ?? (f.type === "number" || f.type === "rupees" ? 0 : "")]));
                const ok = await saveRows(s, index === null ? [...rows, clean] : rows.map((r, i) => (i === index ? { ...r, ...clean } : r)), `${cap(s.records!.one)} ${index === null ? "added" : "saved"}`);
                if (ok) setRow(null);
                return ok;
              }}
            />
          </Sheet>
        );
      })()}
      {pasting && <PasteRows section={pasting} busy={busy} close={() => setPasting(null)} add={async (fresh) => (await saveRows(pasting, [...rowsOf(pasting), ...fresh], `${fresh.length} ${pasting.records!.one}${fresh.length === 1 ? "" : "s"} added`)) && setPasting(null)} />}
      {reading && <ReadDocument company={company} close={() => setReading(false)} save={save} />}
      {doc && (
        <Sheet title="Edit document" close={() => setDoc(null)}>
          <FieldForm fields={[{ k: "name", label: "Name", type: "text", required: true }, { k: "kind", label: "Kind", type: "select", required: true, options: Object.entries(DOC_KINDS).map(([value, label]) => ({ value, label })) }]} values={{ name: doc.name, kind: doc.kind }} busy={busy} cancel={() => setDoc(null)} save={async (_, all) => {
            const ok = !!(await act("PATCH", `/api/company/docs/${doc.id}`, all));
            if (ok) setDoc(null);
            return ok;
          }} />
        </Sheet>
      )}
    </>
  );
}

function PasteRows({ section: s, busy, close, add }: { section: Section; busy: boolean; close: () => void; add: (rows: Row[]) => void }) {
  const [text, setText] = useState("");
  const got = useMemo(() => parseRows(text, s.records!.fields), [text, s]);
  const f = s.records!.fields;
  return (
    <Sheet title={`Paste ${s.records!.one}s`} about="Copy the rows from Excel or Google Sheets and paste them here. A heading row is matched by name; without one, keep the columns in this order." close={close} wide>
      <div className="fform">
        <div className="fform-body">
          <p className="colorder">{f.map((x, i) => <span key={x.k}>{i + 1}. {x.label}</span>)}</p>
          <textarea data-first className="pastebox" rows={8} value={text} spellCheck={false} aria-label="Rows" placeholder={f.map((x) => x.placeholder ?? (x.type === "rupees" ? "48.8 L" : x.type === "date" ? "31/12/2027" : x.label)).join("\t")} onChange={(e) => setText(e.target.value)} />
          {got.rows.length > 0 && <div className="crows preview"><table><thead><tr>{f.map((x) => <th key={x.k}>{x.label}</th>)}</tr></thead><tbody>{got.rows.slice(0, 6).map((r, i) => <tr key={i}>{f.map((x) => <td key={x.k}>{r[x.k] ? show(x, r[x.k]) : "–"}</td>)}</tr>)}</tbody></table>{got.rows.length > 6 && <p>and {got.rows.length - 6} more</p>}</div>}
          {got.bad.length > 0 && <ul className="pastebad">{got.bad.slice(0, 5).map((b) => <li key={b.line}>Line {b.line}: {b.why}</li>)}{got.bad.length > 5 && <li>and {got.bad.length - 5} more</li>}</ul>}
        </div>
        <footer className="fform-foot">{got.bad.length > 0 && got.rows.length > 0 && <small>{got.bad.length} line{got.bad.length === 1 ? "" : "s"} will be left out</small>}<button type="button" className="btn" onClick={close}>Cancel</button><button type="button" className="btn primary" disabled={!got.rows.length || busy} onClick={() => add(got.rows)}>Add {got.rows.length || ""} row{got.rows.length === 1 ? "" : "s"}</button></footer>
      </div>
    </Sheet>
  );
}

function ReadDocument({ company, close, save }: { company: ClientProfile; close: () => void; save: (set: Values, said: string) => Promise<boolean> }) {
  const [state, setState] = useState<{ step: "pick" } | { step: "reading"; name: string } | { step: "review"; name: string; found: Proposal[] } | { step: "failed"; why: string }>({ step: "pick" });
  const [on, setOn] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const read = async (file: File | undefined) => {
    if (!file) return;
    setState({ step: "reading", name: file.name });
    const body = new FormData();
    body.set("file", file);
    const r = await fetch("/api/company/read", { method: "POST", body }).catch(() => null);
    const d = (await r?.json().catch(() => null)) as { proposals?: Proposal[]; error?: string } | null;
    if (!r?.ok || !d?.proposals) return setState({ step: "failed", why: d?.error ?? "The server did not answer" });
    setOn(new Set(d.proposals.filter((p) => !p.now || placeholder(p.now)).map((p) => p.id))); // replacing a value is the person's choice
    setState({ step: "review", name: file.name, found: d.proposals });
  };
  const apply = async () => {
    if (state.step !== "review") return;
    setBusy(true);
    const picked = state.found.filter((p) => on.has(p.id));
    const set: Values = Object.fromEntries(picked.filter((p) => p.kind === "field").map((p) => [p.key, p.value]));
    for (const p of picked.filter((x) => x.kind === "record")) set[p.key] = [...((set[p.key] as Row[]) ?? (getPath(company, p.key) as Row[]) ?? []), p.value as Row];
    if (await save(set, `${picked.length} value${picked.length === 1 ? "" : "s"} saved`)) close();
    setBusy(false);
  };
  return (
    <Sheet title="Fill in from a document" about="Every value found is shown with the words it came from. Nothing is saved until you say so, and the file is not kept." close={close} wide>
      <div className="fform">
        <div className="fform-body">
          {(state.step === "pick" || state.step === "failed") && (
            <>
              {state.step === "failed" && <div className="notice bad"><Icon name="alert" /><span>{state.why}</span></div>}
              <div className={`filedrop${over ? " over" : ""}`} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
                <Icon name="upload" size={18} /><b>Drop a file here, or <u>choose one</u></b><span>PDF, TXT or CSV, up to 20 MB. A scan needs a text layer.</span>
                <input type="file" accept=".pdf,.txt,.md,.csv,application/pdf" aria-label="Document to read" onChange={(e) => void read(e.target.files?.[0])} />
              </div>
            </>
          )}
          {state.step === "reading" && <div className="readwait" role="status"><span className="shimmer">Reading {state.name}</span></div>}
          {state.step === "review" && (state.found.length ? (
            <ul className="found">
              {state.found.map((p) => (
                <li key={p.id}><label>
                  <input type="checkbox" checked={on.has(p.id)} onChange={(e) => setOn((s) => {
                    const n = new Set(s);
                    if (e.target.checked) n.add(p.id);
                    else n.delete(p.id);
                    return n;
                  })} />
                  <span><small>{COMPANY.find((s) => s.id === p.section)?.label}, {p.label}</small><b>{p.shown}</b>{p.now && !placeholder(p.now) && <s>{p.now}</s>}<q>{p.quote}</q><small>Page {p.page}</small></span>
                </label></li>
              ))}
            </ul>
          ) : <div className="readwait"><b>Nothing new in {state.name}</b><p>Its facts are already in the record, or it states none that a bid needs.</p></div>)}
        </div>
        <footer className="fform-foot"><button type="button" className="btn" onClick={close}>{state.step === "review" && !state.found.length ? "Close" : "Cancel"}</button>{state.step === "review" && state.found.length > 0 && <button type="button" className="btn primary" disabled={!on.size || busy} onClick={() => void apply()}>Save {on.size} value{on.size === 1 ? "" : "s"}</button>}</footer>
      </div>
    </Sheet>
  );
}

function Documents({ docs, viewer, edit, remove }: { docs: CompanyDoc[]; viewer: boolean; edit: (d: CompanyDoc) => void; remove: (d: CompanyDoc) => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  return (
    <section id="documents" className="card csec">
      <header><div><h2>Documents</h2><p>Brochures, certificates, work orders and statements. The agent searches their text when you ask whether we qualify.</p></div></header>
      {!viewer && (
        <form className="cupload" method="post" action="/api/company/docs" encType="multipart/form-data">
          <div className={`filedrop slim${over ? " over" : ""}`} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
            <Icon name="upload" size={16} /><b>{files.length ? files.map((f) => f.name).join(", ") : "Drop files here, or choose them"}</b><span>{files.length ? `${files.length} file${files.length === 1 ? "" : "s"}` : "PDF, TXT, MD or CSV, up to 20 MB each, 10 at a time"}</span>
            <input name="files" type="file" multiple required accept=".pdf,.txt,.md,.csv,application/pdf,text/plain,text/markdown,text/csv" aria-label="Company documents" onChange={(e) => setFiles([...(e.target.files ?? [])])} />
          </div>
          {files.length > 0 && <div className="cupload-go"><label htmlFor="dockind">Kind</label><select id="dockind" name="kind" defaultValue="certificate">{Object.entries(DOC_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><button className="btn primary" type="submit"><span className="spin" aria-hidden="true" />Upload</button></div>}
        </form>
      )}
      {docs.length > 0 && (
        <div className="crows"><table className="cards">
          <thead><tr><th>Document</th><th>Kind</th><th className="num">Pages</th><th>Added</th>{!viewer && <th aria-label="Actions" />}</tr></thead>
          <tbody>{docs.map((d) => (
            <tr key={d.id}>
              <td><a className="docname" href={`/company/docs/${d.id}`} target="_blank" rel="noopener"><span className="fileglyph">{d.mime === "application/pdf" ? "PDF" : "TXT"}</span><span><b>{d.name}</b><span className="tiny faint">{fileSize(d.bytes)}{d.scanned ? `, ${d.scanned} scanned page${d.scanned === 1 ? "" : "s"} without text` : ""}</span></span></a></td>
              <td data-label="Kind">{DOC_KINDS[d.kind] ?? d.kind}</td><td className="num" data-label="Pages">{d.pages}</td><td data-label="Added" suppressHydrationWarning>{since(d.created_at)}{d.created_by ? `, ${d.created_by}` : ""}</td>
              {!viewer && <td className="rowmenu"><Menu label={`Actions for ${d.name}`} items={[{ label: "Open", icon: "external", href: `/company/docs/${d.id}` }, { label: "Edit name and kind", icon: "pencil", run: () => edit(d) }, { label: "Delete", icon: "trash", danger: true, run: () => remove(d) }]} /></td>}
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {!docs.length && viewer && <p className="cnone">No documents yet.</p>}
    </section>
  );
}
