"use client";
/** The two score lines drawn on one scale, so moving a number shows what it does. */
import { useEffect, useRef, useState } from "react";
import { CountInput } from "./NumberInput";

export function ScoreBands({ review, shortlist }: { review: number; shortlist: number }) {
  const [r, setR] = useState(String(review));
  const [s, setS] = useState(String(shortlist));
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const form = box.current?.closest("form"); // Cancel resets the form
    const back = () => { setR(String(review)); setS(String(shortlist)); };
    form?.addEventListener("reset", back);
    return () => form?.removeEventListener("reset", back);
  }, [review, shortlist]);
  const at = (v: string) => Math.min(100, Math.max(0, Number(v) || 0));
  const a = at(r), b = Math.max(a, at(s));
  return (
    <div className="bands" ref={box}>
      <div className="bands-bar" aria-hidden="true">
        <span style={{ flexGrow: a }}>{a >= 12 && "Rejected"}</span><span style={{ flexGrow: b - a }}>{b - a >= 12 && "Review"}</span><span style={{ flexGrow: 100 - b }}>{100 - b >= 12 && "Shortlist"}</span>
      </div>
      <div className="bands-in">
        <label>Review from<span className="sp-num"><CountInput name="reviewScore" type="number" min="0" max="100" value={r} onChange={(e) => setR(e.target.value)} /></span></label>
        <label>Shortlist from<span className="sp-num"><CountInput name="shortlistScore" type="number" min="0" max="100" value={s} onChange={(e) => setS(e.target.value)} /></span></label>
        {at(s) < a && <p className="st-bad" role="alert">Shortlist should be higher than Review.</p>}
      </div>
    </div>
  );
}
