/** One small segment per eligibility gate: pass, needs a person, fails. */
import type { Gate } from "../agent/types";

const tone = (s: Gate["status"]) => (s === "pass" || s === "pass_exempt" ? "ok" : s === "fail" ? "bad" : "warn");

export function GateBar({ gates }: { gates: Gate[] }) {
  return (
    <span className="gatebar" role="img" aria-label={`${gates.filter((g) => tone(g.status) === "ok").length} of ${gates.length} gates pass`}>
      {gates.map((g, ki) => <i key={ki} className={`g-${tone(g.status)}`} title={`${g.label}: ${g.status === "unknown" ? "needs a person" : g.status.replace("_", " ")}`} />)}
    </span>
  );
}
