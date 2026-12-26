"use client";
/** A box that takes only a number: letters never get in, and the commas are put where India puts them, as you type. */
import { useLayoutEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { groupDigits, onlyNumber, pastedNumber } from "@/lib/typed";

type Box = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type">;
interface Props extends Box {
  value: number | null;
  change: (n: number | null) => void;
  whole?: boolean; // no part after a point
  plain?: boolean; // no commas: a year
  digits?: number;
}
export function NumberInput({ value, change, whole, plain, digits, onBlur, ...box }: Props) {
  const ref = useRef<HTMLInputElement>(null), caret = useRef<number | null>(null);
  const [typing, setTyping] = useState<string | null>(null); // so that "12." survives until the field is left
  const show = (s: string) => (plain ? s : groupDigits(s));
  const own = value === null || !Number.isFinite(value) ? "" : String(Math.round(value * 100) / 100);
  const text = show(typing !== null && (typing === "" ? value === null : Number(typing) === value) ? typing : own);
  // the commas move, so the caret is kept by the digits before it
  useLayoutEffect(() => {
    if (caret.current === null || !ref.current) return;
    let at = 0;
    for (let left = caret.current; at < text.length && left > 0; at++) if (/[\d.]/.test(text[at])) left--;
    caret.current = null;
    ref.current.setSelectionRange(at, at);
  });
  return (
    <input {...box} ref={ref} type="text" inputMode={whole ? "numeric" : "decimal"} autoComplete="off" value={text}
      onChange={(e) => {
        const raw = e.target.value, paste = (e.nativeEvent as InputEvent).inputType === "insertFromPaste";
        const next = (paste ? pastedNumber : onlyNumber)(raw, { whole, digits });
        caret.current = paste ? next.length : onlyNumber(raw.slice(0, e.target.selectionStart ?? raw.length), { whole, digits }).length;
        setTyping(next);
        change(next === "" ? null : Number(next));
      }}
      onBlur={(e) => { setTyping(null); onBlur?.(e); }} />
  );
}

/** For a form the browser sends itself: a small whole number between two limits. */
export function CountInput({ whole = true, ...box }: InputHTMLAttributes<HTMLInputElement> & { whole?: boolean }) {
  return <input {...box} type="number" inputMode={whole ? "numeric" : "decimal"}
    onKeyDown={(e) => { if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !(whole ? /\d/ : /[\d.]/).test(e.key)) e.preventDefault(); }}
    onWheel={(e) => e.currentTarget.blur()} />; // scrolling the page over it must not change it
}
