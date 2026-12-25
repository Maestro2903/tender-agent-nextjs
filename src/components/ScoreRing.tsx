/** Score as a ring: the arc is the score out of 100; colour by band. "–" when System 1 has not answered. */
import { css } from "../web/page";

export function ScoreRing({ score, size = 40, stroke = 3.5 }: { score: number | null; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const has = score !== null && score !== undefined;
  const band = !has ? "none" : score! >= 70 ? "high" : score! >= 45 ? "mid" : "low";
  const dash = has ? (c * Math.max(0, Math.min(100, score!))) / 100 : 0;
  return (
    <span className={`ring ring-${band}`} style={css(`width:${size}px;height:${size}px`)} title={has ? `Score ${score} of 100` : "Not scored by System 1 yet"}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="ring-track" />
        {has && <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" className="ring-arc" strokeDasharray={`${dash} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
      </svg>
      <b style={css(`font-size:${Math.round(size * 0.34)}px`)}>{has ? score : "–"}</b>
    </span>
  );
}
