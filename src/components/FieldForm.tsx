"use client";
/** One form for every record in the app, drawn from a list of fields (src/lib/company-schema.ts). */
import { useId, useRef, useState, type ReactNode } from "react";
import { inr } from "@/lib/format";
import type { Field } from "@/lib/company-schema";
import { DAY, MOMENT, TIDY } from "@/lib/typed";
import { CodeInput } from "./CodeInput";
import { DateInput } from "./DateInput";
import { Icon } from "./Icon";
import { NumberInput } from "./NumberInput";

export type Values = Record<string, unknown>;
const optionsOf = (f: Field) => (f.options ?? []).map((o) => (typeof o === "string" ? { value: o, label: o } : o));
const isNumber = (f: Field) => f.type === "number" || f.type === "rupees";

/** What is wrong with a value, or "". */
function problem(f: Field, v: unknown): string {
  const blank = v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
  if (blank) return f.required ? `${f.label} is needed` : "";
  if (isNumber(f) && (typeof v !== "number" || !Number.isFinite(v))) return "Write a number";
  if (f.type === "date" && !DAY.test(String(v))) return "Write a date, like 27/08/2026";
  if (f.type === "datetime" && !MOMENT.test(String(v))) return DAY.test(String(v).split("T")[0]) ? "Add the time, like 18:00" : "Write a date and time, like 27/08/2026, 18:00";
  if (isNumber(f) && (v as number) < 0) return "It cannot be below zero";
  return f.check?.(String(v)) ?? "";
}

/** Type and press Enter or comma; paste a whole list at once. */
function Tags({ id, value, change, placeholder }: { id: string; value: string[]; change: (v: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const next = [...new Set([...value, ...raw.split(/[,\n;]+/).map((x) => x.trim()).filter(Boolean)])];
    setText("");
    if (next.length !== value.length) change(next);
  };
  return (
    <div className="tagbox" onClick={(e) => e.target === e.currentTarget && document.getElementById(id)?.focus()}>
      {value.map((t) => <span key={t}>{t}<button type="button" aria-label={`Remove ${t}`} onClick={() => change(value.filter((x) => x !== t))}><Icon name="x" size={11} /></button></span>)}
      <input
        id={id}
        value={text}
        placeholder={value.length ? "" : placeholder ?? "Type and press Enter"}
        onChange={(e) => (/[,\n;]/.test(e.target.value) ? add(e.target.value) : setText(e.target.value))}
        onPaste={(e) => {
          const t = e.clipboardData.getData("text");
          if (!/[,\n;]/.test(t)) return;
          e.preventDefault();
          add(t);
        }}
        onBlur={() => text.trim() && add(text)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            add(text);
          } else if (e.key === "Backspace" && !text && value.length) change(value.slice(0, -1));
        }}
      />
    </div>
  );
}

/** Many from a known list, as chips you switch on; a long list can be searched. */
function Choices({ id, field, value, change }: { id: string; field: Field; value: string[]; change: (v: string[]) => void }) {
  const [q, setQ] = useState("");
  const all = optionsOf(field);
  const extra = value.filter((v) => !all.some((o) => o.value === v)).map((v) => ({ value: v, label: v }));
  const shown = [...extra, ...all].filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="choicebox">
      {all.length > 10 && (
        <div className="choicebox-top">
          <input id={id} type="search" value={q} placeholder="Find one" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
          <span>{value.length} chosen</span>
          <button type="button" className="btn sm ghost" onClick={() => change(value.length === all.length ? [] : all.map((o) => o.value))}>{value.length === all.length ? "Clear" : "All"}</button>
        </div>
      )}
      <div className="choicebox-list" role="group" aria-label={field.label}>
        {shown.map((o) => (
          <button key={o.value} type="button" aria-pressed={value.includes(o.value)} onClick={() => change(value.includes(o.value) ? value.filter((x) => x !== o.value) : [...value, o.value])}>
            {value.includes(o.value) && <Icon name="check" size={12} />}{o.label}
          </button>
        ))}
        {!shown.length && <small>Nothing matches</small>}
      </div>
    </div>
  );
}

interface Props {
  fields: Field[];
  values: Values;
  save: (changed: Values, all: Values) => Promise<boolean>;
  cancel: () => void;
  label?: string;
  busy?: boolean;
  focus?: string; // the field to start on
  onDirty?: (dirty: boolean) => void;
  /** Fills in other fields from one just typed (PAN from the GSTIN). */
  derive?: (k: string, v: unknown, all: Values) => Values;
  extra?: ReactNode;
  footer?: ReactNode;
}

export function FieldForm({ fields, values, save, cancel, label = "Save", busy, focus, onDirty, derive, extra, footer }: Props) {
  const uid = useId();
  const [now, setNow] = useState<Values>(values);
  const [shown, setShown] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? "") === JSON.stringify(b ?? "");

  const set = (f: Field, v: unknown) => {
    let next = { ...now, [f.k]: v };
    if (derive) next = { ...next, ...derive(f.k, v, next) };
    setNow(next);
    setShown((s) => ({ ...s, [f.k]: s[f.k] ? problem(f, v) : "" })); // an error clears as soon as it is fixed, and never appears mid-word
    onDirty?.(fields.some((x) => !same(next[x.k], values[x.k])));
  };
  const submit = async () => {
    const wrong = Object.fromEntries(fields.map((f) => [f.k, problem(f, now[f.k])]).filter(([, e]) => e));
    setShown(wrong);
    const first = fields.find((f) => wrong[f.k]);
    if (first) return void document.getElementById(`${uid}-${first.k}`)?.focus();
    const changed = Object.fromEntries(fields.filter((f) => !same(now[f.k], values[f.k])).map((f) => [f.k, now[f.k]]));
    if (await save(changed, now)) onDirty?.(false);
  };

  const control = (f: Field) => {
    const id = `${uid}-${f.k}`;
    const v = now[f.k];
    const common = { id, "aria-invalid": shown[f.k] ? true : undefined, "aria-describedby": shown[f.k] || f.hint ? `${id}-note` : undefined, "data-first": focus === f.k ? "" : undefined, onBlur: () => setShown((s) => ({ ...s, [f.k]: v === values[f.k] ? s[f.k] ?? "" : problem(f, v) })) };
    if (f.type === "select") {
      const opts = optionsOf(f);
      const own = v && !opts.some((o) => o.value === v) ? [{ value: String(v), label: String(v) }] : [];
      return <select {...common} value={String(v ?? "")} onChange={(e) => set(f, e.target.value)}><option value="">Choose</option>{[...own, ...opts].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
    }
    if (f.type === "code") return <CodeInput id={id} value={String(v ?? "")} change={(x) => set(f, x)} recovery={f.recovery} invalid={!!shown[f.k]} describedBy={shown[f.k] ? `${id}-note` : undefined} />;
    if (f.type === "textarea") return <textarea {...common} rows={3} value={String(v ?? "")} placeholder={f.placeholder} onChange={(e) => set(f, e.target.value)} />;
    if (f.type === "tags") return <Tags id={id} value={(v as string[]) ?? []} change={(x) => set(f, x)} placeholder={f.placeholder} />;
    if (f.type === "choices") return <Choices id={id} field={f} value={(v as string[]) ?? []} change={(x) => set(f, x)} />;
    if (isNumber(f)) {
      return (
        <span className={`affix${f.type === "rupees" ? " rupee" : ""}`}>
          {f.type === "rupees" && <i aria-hidden="true">₹</i>}
          <NumberInput {...common} whole={f.type === "number" && !f.decimal} plain={f.k.endsWith("incorporated")} digits={f.k.endsWith("incorporated") ? 4 : undefined} value={typeof v === "number" ? v : null} change={(n) => set(f, n)} />
          {f.type === "rupees" ? <em>{typeof v === "number" && v >= 100_000 ? inr(v) : ""}</em> : f.unit && <em>{f.unit}</em>}
        </span>
      );
    }
if (f.type === "date" || f.type === "datetime") return <DateInput id={id} time={f.type === "datetime"} label={f.label} value={String(v ?? "").slice(0, 16)} change={(x) => set(f, x)} required={f.required} first={focus === f.k} invalid={!!shown[f.k]} describedBy={shown[f.k] || f.hint ? `${id}-note` : undefined} onBlur={common.onBlur} />;
    const tidy = f.tidy ? TIDY[f.tidy] : f.upper ? (x: string) => x.toUpperCase().trimStart() : (x: string) => x;
    return <input {...common} type="text" inputMode={f.tidy === "phone" ? "tel" : f.tidy === "email" ? "email" : undefined} maxLength={f.max} autoComplete="off" autoCapitalize={f.tidy === "email" ? "none" : undefined} spellCheck={f.tidy || f.upper ? false : undefined} value={String(v ?? "")} placeholder={f.placeholder} onChange={(e) => set(f, tidy(e.target.value))} />;
  };

  return (
    <form
      ref={form}
      className="fform"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
      }}
    >
      <div className="fform-body">
        {fields.map((f) =>
          f.type === "switch" ? (
            <label key={f.k} className="ffield fswitch switch"><input type="checkbox" checked={!!now[f.k]} onChange={(e) => set(f, e.target.checked)} /><span><b>{f.label}</b>{f.hint && <small>{f.hint}</small>}</span></label>
          ) : (
            <div key={f.k} className={`ffield${f.half ? " half" : ""}${f.half && (f.type === "text" || f.type === "datetime") ? " long" : ""}`}>
              <label htmlFor={`${uid}-${f.k}`}>{f.label}{!f.required && <small>Optional</small>}</label>
              {control(f)}
              {(shown[f.k] || f.hint) && <p id={`${uid}-${f.k}-note`} className={shown[f.k] ? "wrong" : undefined} role={shown[f.k] ? "alert" : undefined}>{shown[f.k] || f.hint}</p>}
            </div>
          ),
        )}
        {extra}
      </div>
      <footer className="fform-foot">
        {footer}
        <button type="button" className="btn" onClick={cancel}>Cancel</button>
        <button type="submit" className="btn primary" disabled={busy} aria-busy={busy || undefined}><span className="spin" aria-hidden="true" />{label}</button>
      </footer>
    </form>
  );
}
