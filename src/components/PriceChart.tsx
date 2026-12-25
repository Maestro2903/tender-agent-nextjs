"use client";
/** One product's winning prices over time, one dot a tender, with our own price range behind them. */
import { useEffect, useRef, useState } from "react";
import { fmtIst } from "@/lib/format";
import { each } from "@/lib/prices";
import type { Award } from "@/lib/views";

const H = 220, L = 62, R = 16, T = 14, B = 28;
const rs = (n: number) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n)}`;
const day = (iso: string) => fmtIst(`${iso}T12:00:00+05:30`, { time: false, year: true });

/** Round steps for the scale: 1, 2 or 5 times a power of ten. */
function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 4 || hi / 4 || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].find((m) => m * p >= raw)! * p;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) out.push(v);
  return out;
}

export function PriceChart({ rows, ours }: { rows: Award[]; ours: [number, number] }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(900);
  const [on, setOn] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  const pts = rows.filter((a) => a.awarded_on).sort((a, b) => a.awarded_on!.localeCompare(b.awarded_on!));
  if (pts.length < 2) return null;
  const t = pts.map((a) => Date.parse(a.awarded_on!)), v = pts.map(each), t0 = t[0], span = t.at(-1)! - t0 || 1;
  // scaled to the results; our range runs off the top when it is much wider
  const ys = ticks(Math.min(...v, ours[0]), Math.max(...v, ours[0])), lo = ys[0], hi = ys.at(-1)!;
  const x = (n: number) => L + 14 + ((n - t0) / span) * (w - L - R - 28), y = (n: number) => T + (1 - (n - lo) / (hi - lo)) * (H - T - B);
  const a = on === null ? null : pts[on];
  const near = (px: number, py: number) => {
    const d = pts.map((_, i) => Math.hypot(x(t[i]) - px, y(v[i]) - py)), i = d.indexOf(Math.min(...d));
    setOn(d[i] < 60 ? i : null);
  };
  return (
    <figure className="pchart">
      <figcaption>
        {pts.some((p) => !p.ours) && <span><i className="dot" />Won by others</span>}{pts.some((p) => p.ours) && <span><i className="dot us" />Won by you</span>}<span><i className="band" />Your price, with GST</span>
      </figcaption>
      <div ref={box} className="pchart-box">
        <svg width={w} height={H} role="img" aria-label={`Winning price of one unit, from ${day(pts[0].awarded_on!)} to ${day(pts.at(-1)!.awarded_on!)}. The table below has every value.`}
          onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); near(e.clientX - r.left, e.clientY - r.top); }} onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); near(e.clientX - r.left, e.clientY - r.top); }} onPointerLeave={() => setOn(null)}>
          <rect className="p-band" x={L} width={Math.max(0, w - L - R)} y={y(Math.min(ours[1], hi))} height={Math.max(2, y(ours[0]) - y(Math.min(ours[1], hi)))} /><line className="p-low" x1={L} x2={w - R} y1={y(ours[0])} y2={y(ours[0])} />
          {ys.map((n) => <g key={n}><line className="p-grid" x1={L} x2={w - R} y1={y(n)} y2={y(n)} /><text x={L - 10} y={y(n) + 4} textAnchor="end">{rs(n)}</text></g>)}
          <text x={x(t0)} y={H - 6} textAnchor="start">{day(pts[0].awarded_on!)}</text><text x={x(t.at(-1)!)} y={H - 6} textAnchor="end">{day(pts.at(-1)!.awarded_on!)}</text>
          {pts.map((p, i) => <circle key={p.id} className={`p-dot${p.ours ? " us" : ""}${on === i ? " on" : ""}`} cx={x(t[i])} cy={y(v[i])} r={on === i ? 7 : 5.5} />)}
        </svg>
        {a && <div className="p-tip" style={{ left: Math.min(w - 220, Math.max(0, x(t[on!]) + 14)), top: Math.max(0, Math.min(H - 84, y(v[on!]) - 38)) }}><b>{rs(each(a))} each</b><span>{a.ours ? "Won by you" : a.winner || "Winner not noted"}</span><span>{new Intl.NumberFormat("en-IN").format(a.quantity)} units, {day(a.awarded_on!)}</span></div>}
      </div>
    </figure>
  );
}
