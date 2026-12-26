"use client";
/** Who has this tender: a small menu of the people it can be given to. */
import { useId, useRef } from "react";
import { useAct } from "@/lib/act";
import { toast } from "@/lib/toast";
import { Icon } from "./Icon";

export function Owner({ tenderId, owner, people, me, viewer }: { tenderId: string; owner: string | null; people: string[]; me: string; viewer: boolean }) {
  const { act, busy } = useAct();
  const id = useId(), button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const all = [...new Set([me, ...people])];
  const give = async (to: string | null) => {
    box.current?.hidePopover();
    if (to !== owner && (await act("POST", "/api/tenders/assign", { ids: [tenderId], to }))) toast(to ? `${to === me ? "You have" : `${to} has`} this tender` : "Nobody has this tender now");
  };
  if (viewer) return owner ? <span className="rec-fact"><Icon name="user" size={14} />{owner}</span> : null;
  return (
    <>
      <button ref={button} type="button" className="rec-fact ownerbtn" popoverTarget={id} aria-haspopup="menu" disabled={busy} title="Who works on this tender"><Icon name="user" size={14} />{owner ?? "Give to someone"}<Icon name="chevronDown" size={12} /></button>
      <div ref={box} id={id} popover="auto" role="menu" aria-label="Who has it" className="menu start" onBeforeToggle={(e) => {
        if (e.newState !== "open" || CSS.supports("position-area: bottom")) return;
        const b = button.current!.getBoundingClientRect();
        box.current!.style.left = `${Math.min(b.left, innerWidth - 232)}px`;
        box.current!.style.top = `${b.bottom + 6}px`;
      }}>
        {all.map((n) => <button key={n} type="button" role="menuitem" onClick={() => void give(n)}><Icon name={n === owner ? "check" : "user"} size={15} />{n}{n === me && " (you)"}</button>)}
        {owner && <button type="button" role="menuitem" onClick={() => void give(null)}><Icon name="x" size={15} />Nobody</button>}
      </div>
    </>
  );
}
