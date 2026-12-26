"use client";
/** Whether the buyer changed the tender: checked by itself where the portal allows it, and by a person on GeM. */
import { useState } from "react";
import { useAct } from "@/lib/act";
import { isSite, PORTAL_NAME, since } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { AfterView } from "@/lib/views";
import { FieldForm } from "./FieldForm";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";

export function Watched({ tenderId, portal, open, closes, after: { automatic, watch: w }, mayEdit }: { tenderId: string; portal: string; open: { href: string; copy: string; note: string } | null; closes: string; after: AfterView; mayEdit: boolean }) {
  const { act, busy } = useAct();
  const [writing, setWriting] = useState(false);
  const path = `/api/tenders/${encodeURIComponent(tenderId)}`;
  const failed = w?.result.startsWith("Could not");
  return (
    <div className="watched">
      <Icon name={failed ? "alert" : "clock"} size={16} />
      <span suppressHydrationWarning>
        <b>{failed ? "The last check did not work" : w?.checked_at ? (w.result === "Nothing changed" ? `Nothing changed when checked ${since(w.checked_at)}` : `Changed, found ${since(w.checked_at)}`) : "Not checked for changes yet"}</b>
        <small>{automatic ? "Closing date, opening date, EMD and documents are checked by themselves." : Object.entries(PORTAL_NAME).some(([k, n]) => n === portal && isSite(k)) ? "A new closing date is picked up by the morning run. For anything else, look there." : `${portal} asks for a CAPTCHA, so open it there and look at the dates and documents.`}{w?.checked_at && w.by !== "Portal" ? ` Last looked at by ${w.by}.` : ""}</small>
      </span>
      {mayEdit && <div className="actions">
        {automatic ? <button className="btn sm" type="button" disabled={busy} onClick={async () => {
          const d = await act<{ changes: string[] }>("POST", `${path}/check`);
          if (d) toast(d.changes.length ? "The buyer changed it" : "Nothing changed", { text: d.changes.join(". ") || undefined, tone: d.changes.length ? "warn" : "ok" });
        }}>{busy ? "Checking" : "Check now"}</button> : <>
          {open && <a className="btn sm" href={open.href} target="_blank" rel="noopener" data-copy={open.copy} data-copy-note={open.note}><Icon name="external" size={13} />Look there</a>}
          <button className="btn sm" type="button" disabled={busy} onClick={async () => (await act("POST", `${path}/checked`, { changed: false })) && toast("Noted: nothing changed")}>Nothing changed</button>
          <button className="btn sm" type="button" onClick={() => setWriting(true)}>It changed</button>
        </>}
      </div>}
      {writing && (
        <Sheet title="What changed?" about="The tender is scored again, and an approved price has to be approved again." close={() => setWriting(false)}>
          <FieldForm label="Save the change" busy={busy} cancel={() => setWriting(false)} values={{ closes, what: "" }}
            fields={[{ k: "closes", label: "Bid closes", type: "datetime", hint: "As the portal shows it now" }, { k: "what", label: "Anything else", type: "textarea", placeholder: "New corrigendum: quantity is now 120" }]}
            save={async (_, all) => {
              const ok = await act("POST", `${path}/checked`, { changed: true, closes: all.closes || null, what: all.what || null });
              if (ok) { toast("Change saved", { text: "Add the new PDF from the menu if the buyer published one." }); setWriting(false); }
              return !!ok;
            }} />
        </Sheet>
      )}
    </div>
  );
}
