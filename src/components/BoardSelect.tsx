"use client";
/** Choosing several rows on the board, and the bar that acts on them. Shift picks a range. */
import { useEffect, useRef, useState } from "react";
import { useAct } from "@/lib/act";
import { toast } from "@/lib/toast";
import { useCan } from "./Can";
import { DecideSheet } from "./DecideSheet";
import { Icon } from "./Icon";

const boxes = () => [...document.querySelectorAll<HTMLInputElement>(".rowpick")];

export function BoardSelect({ decided }: { decided: boolean }) {
  const { act, remove, busy } = useAct();
  const can = useCan();
  const [ids, setIds] = useState<string[]>([]);
  const [asking, setAsking] = useState<"no_bid" | "hold" | null>(null);
  const last = useRef<HTMLInputElement | null>(null);
  const sync = () => {
    const all = boxes();
    const on = all.filter((b) => b.checked);
    const head = document.querySelector<HTMLInputElement>(".pickall");
    if (head) {
      head.checked = on.length > 0 && on.length === all.length;
      head.indeterminate = on.length > 0 && on.length < all.length;
    }
    setIds(on.map((b) => b.value));
  };
  const clear = () => {
    boxes().forEach((b) => (b.checked = false));
    sync();
  };
  useEffect(() => {
    const ac = new AbortController();
    document.addEventListener("click", (e) => {
      const b = e.target as HTMLInputElement;
      if (b.classList?.contains("pickall")) {
        boxes().forEach((o) => (o.checked = b.checked));
        return sync();
      }
      if (!b.classList?.contains("rowpick")) return;
      if (e.shiftKey && last.current) {
        const all = boxes();
        const [x, y] = [all.indexOf(last.current), all.indexOf(b)].sort((m, n) => m - n);
        all.slice(Math.max(0, x), y + 1).forEach((o) => (o.checked = b.checked));
      }
      last.current = b;
      sync();
    }, { signal: ac.signal });
    document.addEventListener("keydown", (e) => e.key === "Escape" && !document.querySelector("dialog[open]") && clear(), { signal: ac.signal });
    return () => ac.abort();
  }, []);
  if (!ids.length) return null;
  const what = `${ids.length} tender${ids.length === 1 ? "" : "s"}`;
  const all = ids.length === boxes().length;
  return (
    <>
      <div className="bulkbar" role="toolbar" aria-label="Selected tenders">
        <span><b>{ids.length}</b> selected</span>
        <button type="button" onClick={() => {
          boxes().forEach((b) => (b.checked = !all));
          sync();
        }}>{all ? "None" : "All on this page"}</button>
        <i />
        {!can("decide") ? null : decided ? (
          <button type="button" disabled={busy} onClick={async () => (await act("POST", "/api/tenders/undecide", { ids })) && (toast(`${what} back to undecided`), clear())}><Icon name="undo" size={14} />Clear decision</button>
        ) : (
          <>
            <button type="button" onClick={() => setAsking("no_bid")}><Icon name="x" size={14} />No bid</button>
            <button type="button" onClick={() => setAsking("hold")}><Icon name="clock" size={14} />Hold</button>
          </>
        )}
        {ids.length === 2 && <a href={`/compare?a=${encodeURIComponent(ids[0])}&b=${encodeURIComponent(ids[1])}`}><Icon name="compare" size={14} />Compare</a>}
        {ids.length <= 3 && can("assistant.edit") && <a href={`/ask?${ids.map((x) => `t=${encodeURIComponent(x)}`).join("&")}`}><Icon name="message" size={14} />Ask</a>}
        {can("delete") && <button type="button" className="danger" disabled={busy} onClick={() => void remove("tender", ids, what, clear)}><Icon name="trash" size={14} />Delete</button>}
        <button type="button" aria-label="Clear the selection" onClick={clear}><Icon name="x" size={14} /></button>
      </div>
      {asking && <DecideSheet ids={ids} decision={asking} close={() => setAsking(null)} done={clear} />}
    </>
  );
}
