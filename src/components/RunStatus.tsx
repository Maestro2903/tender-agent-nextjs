/** A run's status the way trigger.dev shows it: an icon and a coloured word, no pill. */
import { Icon, type IconName } from "./Icon";

const S: Record<string, { text: string; icon: IconName | ""; tone: string }> = {
  running: { text: "Running", icon: "", tone: "info" },
  done: { text: "Done", icon: "check", tone: "ok" },
  partial: { text: "Done, with problems", icon: "alert", tone: "warn" },
  failed: { text: "Failed", icon: "x", tone: "bad" },
  cancelled: { text: "Stopped", icon: "stop", tone: "quiet" },
};

export function RunStatus({ status }: { status: string }) {
  const s = S[status] ?? { text: status, icon: "help" as const, tone: "quiet" };
  return (
    <span className={`rstatus ${s.tone}`}>
      {s.icon ? <Icon name={s.icon} size={14} /> : <span className="rspin" aria-hidden="true" />}
      {s.text}
    </span>
  );
}
