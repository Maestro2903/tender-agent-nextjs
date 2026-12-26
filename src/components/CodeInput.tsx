"use client";
/**
 * The 6-digit code of an authenticator app, a box for each digit. One real field lies over the boxes, so pasting,
 * the keyboard's suggestion and a screen reader work as in any field. A recovery code gets a plain field instead.
 */
import { useEffect, useId, useRef, useState } from "react";

const SIZE = 6;
interface Props {
  id?: string;
  name?: string; // for a form the browser sends itself
  value?: string;
  change?: (v: string) => void;
  recovery?: boolean; // a recovery code may be given instead
  auto?: boolean; // send the form at the sixth digit
  invalid?: boolean;
  describedBy?: string;
}
export function CodeInput({ id, name, value, change, recovery, auto, invalid, describedBy }: Props) {
  const own = useId(), at = id ?? own;
  const [typed, setTyped] = useState(""), [plain, setPlain] = useState(false), [on, setOn] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (auto) box.current?.focus();
    if (box.current === document.activeElement) setOn(true); // it had the focus before this ran
  }, [auto]);
  const now = value ?? typed, set = (v: string) => { setTyped(v); change?.(v); };
  const swap = () => { set(""); setPlain(!plain); setTimeout(() => box.current?.focus()); };
  const common = { ref: box, id: at, name, required: true, autoCapitalize: "none", spellCheck: false, "data-first": "", "aria-invalid": invalid || undefined, "aria-describedby": describedBy };
  return (
    <>
      {plain ? <input {...common} type="text" className="codeplain" autoComplete="off" maxLength={20} value={now} onChange={(e) => set(e.target.value)} /> : (
        <div className="codeboxes" data-on={on || undefined} data-bad={invalid || undefined}>
          <input {...common} type="text" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" title="6 digits" value={now}
            onFocus={() => setOn(true)} onBlur={() => setOn(false)}
            onSelect={(e) => { const n = e.currentTarget.value.length; if (e.currentTarget.selectionStart === e.currentTarget.selectionEnd && e.currentTarget.selectionStart !== n) e.currentTarget.setSelectionRange(n, n); }}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "").slice(0, SIZE), form = e.target.form;
              set(v);
              if (auto && v.length === SIZE) setTimeout(() => form?.requestSubmit());
            }} />
          {Array.from({ length: SIZE }, (_, i) => <span key={i} aria-hidden="true" className={on && i === Math.min(now.length, SIZE - 1) ? "at" : undefined}>{now[i] ?? ""}</span>)}
        </div>
      )}
      {recovery && <button type="button" className="link small codeswap" onClick={swap}>{plain ? "Use the code from the app" : "Use a recovery code instead"}</button>}
    </>
  );
}
