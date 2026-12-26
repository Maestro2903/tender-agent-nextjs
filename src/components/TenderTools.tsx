"use client";
/** What people do to a tender besides deciding: correct it, add files, keep notes and a checklist, delete it. */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Edits } from "@/agent/edits";
import { istDate } from "@/agent/time";
import type { Tender } from "@/agent/types";
import { useAct } from "@/lib/act";
import { TENDER } from "@/lib/company-schema";
import { fmtIst, since, tidyTitle } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { TenderView } from "@/lib/views";
import { ReminderSheet } from "./Calendar";
import { FieldForm, type Values } from "./FieldForm";
import { FileDrop } from "./FileDrop";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { useCan } from "./Can";
import { Sheet } from "./Sheet";

/** An instant as the date box wants it, in Indian time. */
const local = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 16) : "");

export function TenderMenu({ tender: t, edits, decided, viewer }: { tender: Tender; edits: Edits; decided: boolean; viewer: boolean }) {
  const { act, remove, busy } = useAct();
  const can = useCan();
  const router = useRouter();
  const [sheet, setSheet] = useState<"edit" | "files" | "remind" | null>(null);
  const [chosen, setChosen] = useState(0); // files picked in the box
  const dirty = useRef(false);
  const f = t.fields as unknown as Record<string, unknown>;
  const values: Values = Object.fromEntries(TENDER.map((x) => [x.k, x.k === "title" ? t.listing.title : x.k === "buyer" ? t.listing.buyerOffice || t.listing.buyerOrg : x.k === "refNo" ? t.listing.refNo : x.type === "datetime" ? local((f[x.k] as string | null) ?? (x.k === "bidEndAt" ? t.listing.bidEndAt : null)) : f[x.k] ?? null]));
  const changed = Object.keys(edits);
  useEffect(() => {
    const open = () => setSheet("files");
    addEventListener("tender:add-files", open);
    return () => removeEventListener("tender:add-files", open);
  }, []);
  if (viewer && !can("delete")) return null;
  return (
    <>
      <Menu label="More actions" className="btn icononly" items={[
        !viewer && { label: "Edit details", icon: "pencil", run: () => setSheet("edit") },
        !viewer && { label: "Add a document", icon: "upload", run: () => setSheet("files") },
        !viewer && { label: "Remind me", icon: "bell", run: () => setSheet("remind") },
        !!t.fields.bidEndAt && { label: "Add closing time to calendar", icon: "calendar", href: `/api/tenders/${encodeURIComponent(t.tenderId)}/calendar.ics` },
        decided && can("decide") && { label: "Clear the decision", icon: "undo", run: async () => void ((await act("POST", "/api/tenders/undecide", { ids: [t.tenderId] })) && toast("Decision cleared")) },
        can("delete") && { label: "Delete tender", icon: "trash", danger: true, run: () => void remove("tender", [t.tenderId], "Tender", () => router.push("/")) },
      ]} />
      {sheet === "remind" && <ReminderSheet day={istDate()} tender={{ id: t.tenderId, title: tidyTitle(t.listing.title) || t.listing.refNo }} close={() => setSheet(null)} />}
      {sheet === "edit" && (
        <Sheet side title="Edit details" about="Your value wins over the document's, and the eligibility checks and score use it straight away." close={() => setSheet(null)} dirty={() => dirty.current}>
          <FieldForm
            fields={TENDER.map((x) => (edits[x.k] ? { ...x, hint: `Changed by ${edits[x.k].by}. ${x.required ? "" : "Clear the box to use the document's value again"}` } : x))}
            values={values}
            busy={busy}
            onDirty={(d) => (dirty.current = d)}
            cancel={() => setSheet(null)}
            save={async (set) => {
              if (!Object.keys(set).length) {
                setSheet(null);
                return true;
              }
              const r = await act<{ score: number | null }>("PATCH", `/api/tenders/${encodeURIComponent(t.tenderId)}`, { set });
              if (!r) return false;
              const moved = r.score !== null && t.scorecard && r.score !== t.scorecard.score;
              toast("Details saved", { text: moved ? `The score went from ${t.scorecard!.score} to ${r.score}.` : "The eligibility checks are up to date." });
              setSheet(null);
              return true;
            }}
            footer={changed.length > 0 && <small>{changed.length} changed by hand</small>}
          />
        </Sheet>
      )}
      {sheet === "files" && (
        <Sheet title="Add a document" about="A corrigendum, the buyer's terms, or a BoQ you downloaded. The agent reads the tender again with it." close={() => { setSheet(null); setChosen(0); }}>
          <form className="fform" onSubmit={async (e) => {
            e.preventDefault();
            const r = await act<{ added: number; runId: string | null }>("POST", `/api/tenders/${encodeURIComponent(t.tenderId)}/documents`, new FormData(e.currentTarget));
            if (!r) return;
            setSheet(null);
            toast(`${r.added} document${r.added === 1 ? "" : "s"} added`, { text: r.runId ? "The agent is reading the tender again." : "It is read in the next run.", action: r.runId ? { label: "Watch", href: `/runs/${r.runId}` } : undefined });
          }}>
            <div className="fform-body"><FileDrop id="more-files" name="files" accept="application/pdf" hint="Up to 8 files, 24 MB each" onFiles={setChosen} /></div>
            <footer className="fform-foot"><button type="button" className="btn" onClick={() => setSheet(null)}>Cancel</button><button type="submit" className="btn primary" disabled={busy || !chosen} aria-busy={busy || undefined}><span className="spin" aria-hidden="true" />{chosen > 1 ? `Add ${chosen} files` : "Add and read"}</button></footer>
          </form>
        </Sheet>
      )}
    </>
  );
}

export function RemoveFile({ tenderId, fileId, name }: { tenderId: string; fileId: string; name: string }) {
  const { act } = useAct();
  return <Menu label={`Actions for ${name}`} items={[{ label: "Remove file", icon: "trash", danger: true, run: async () => {
    const { confirmDialog } = await import("@/lib/confirm");
    if (!(await confirmDialog({ title: `Remove ${name}?`, text: "The file is deleted for good, and the tender is read again without it.", action: "Remove", danger: true }))) return;
    if (await act("DELETE", `/api/tenders/${encodeURIComponent(tenderId)}/documents/${encodeURIComponent(fileId)}`)) toast("File removed", { text: "The agent reads the tender again." });
  } }]} />;
}

export function Checklist({ tenderId, tasks, viewer }: { tenderId: string; tasks: TenderView["tasks"]; viewer: boolean }) {
  const { act, busy } = useAct();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const base = `/api/tenders/${encodeURIComponent(tenderId)}/tasks`;
  const done = tasks.filter((t) => t.done_at).length;
  const drop = async (t: TenderView["tasks"][number]) => {
    if (await act("DELETE", `/api/tasks/${t.id}`)) toast("Item deleted", { action: { label: "Undo", run: () => void act("POST", base, { titles: [t.title] }) } });
  };
  const rename = async () => {
    if (!editing) return;
    const e = editing;
    setEditing(null);
    if (e.title.trim() && e.title !== tasks.find((t) => t.id === e.id)?.title) await act("PATCH", `/api/tasks/${e.id}`, { title: e.title.trim() });
  };
  return (
    <section className="card">
      <div className="card-head"><div><h2>Bid checklist</h2><p>{tasks.length ? `${done} of ${tasks.length} done` : "What has to be ready before this bid goes in"}</p></div>{!viewer && <button className="btn sm" type="button" disabled={busy} onClick={async () => {
        const r = await act<{ added: number }>("POST", base, { suggest: true });
        if (r) toast(r.added ? `${r.added} items added` : "Nothing new to add", { text: "From this tender's own requirements.", tone: r.added ? "ok" : "info" });
      }}><Icon name="sparkle" size={13} />Suggest items</button>}</div>
      {tasks.length > 0 && <span className="meter checkmeter"><i style={{ width: `${(done / tasks.length) * 100}%` }} /></span>}
      <ul className="checks">
        {tasks.map((t) => (
          <li key={t.id} className={t.done_at ? "done" : undefined}>
            <input type="checkbox" aria-label={t.title} checked={!!t.done_at} disabled={viewer || busy} onChange={(e) => void act("PATCH", `/api/tasks/${t.id}`, { done: e.target.checked })} />
            {editing?.id === t.id ? <input className="inline" autoFocus value={editing.title} aria-label="Item" onChange={(e) => setEditing({ id: t.id, title: e.target.value })} onBlur={() => void rename()} onKeyDown={(e) => (e.key === "Enter" ? e.currentTarget.blur() : e.key === "Escape" && setEditing(null))} /> : <span>{t.title}{t.done_at && <small suppressHydrationWarning>{t.done_by}, {since(t.done_at)}</small>}</span>}
            {!viewer && <Menu label={`Actions for ${t.title}`} items={[{ label: "Edit", icon: "pencil", run: () => setEditing({ id: t.id, title: t.title }) }, { label: "Delete", icon: "trash", danger: true, run: () => void drop(t) }]} />}
          </li>
        ))}
      </ul>
      {!viewer && (
        <form className="addline" onSubmit={async (e) => {
          e.preventDefault();
          if (text.trim() && (await act("POST", base, { titles: [text.trim()] }))) setText("");
        }}><Icon name="plus" size={14} /><input value={text} placeholder="Add an item" aria-label="New checklist item" onChange={(e) => setText(e.target.value)} /><button className="btn sm" type="submit" disabled={!text.trim() || busy}>Add</button></form>
      )}
    </section>
  );
}

export function Notes({ tenderId, notes, me, viewer }: { tenderId: string; notes: TenderView["notes"]; me: string; viewer: boolean }) {
  const { act, busy } = useAct();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const base = `/api/tenders/${encodeURIComponent(tenderId)}/notes`;
  return (
    <section className="card">
      <div className="card-head"><div><h2>Notes</h2><p>For the team. The agent does not read them.</p></div></div>
      {!viewer && (
        <form className="noteform" onSubmit={async (e) => {
          e.preventDefault();
          if (text.trim() && (await act("POST", base, { text }))) setText("");
        }}>
          <textarea rows={2} value={text} placeholder="Write a note" aria-label="New note" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && e.currentTarget.form?.requestSubmit()} />
          <button className="btn sm primary" type="submit" disabled={!text.trim() || busy}>Add note</button>
        </form>
      )}
      <ul className="notes">
        {notes.map((n) => (
          <li key={n.id}>
            <span className="avatar" aria-hidden="true">{n.by.slice(0, 1).toUpperCase()}</span>
            <div>
              <small><b>{n.by}</b> <time dateTime={n.at} title={fmtIst(n.at)} suppressHydrationWarning>{since(n.at)}</time>{n.edited_at ? ", edited" : ""}</small>
              {editing?.id === n.id ? (
                <form className="noteform" onSubmit={async (e) => {
                  e.preventDefault();
                  if (await act("PATCH", `/api/notes/${n.id}`, { text: editing.text })) setEditing(null);
                }}><textarea rows={3} autoFocus value={editing.text} aria-label="Note" onChange={(e) => setEditing({ id: n.id, text: e.target.value })} /><span><button type="button" className="btn sm" onClick={() => setEditing(null)}>Cancel</button><button className="btn sm primary" type="submit" disabled={!editing.text.trim() || busy}>Save</button></span></form>
              ) : <p>{n.body}</p>}
            </div>
            {n.by === me && !viewer && <Menu label="Note actions" items={[{ label: "Edit", icon: "pencil", run: () => setEditing({ id: n.id, text: n.body }) }, { label: "Delete", icon: "trash", danger: true, run: async () => {
              if (await act("DELETE", `/api/notes/${n.id}`)) toast("Note deleted", { action: { label: "Undo", run: () => void act("POST", base, { text: n.body }) } });
            } }]} />}
          </li>
        ))}
        {!notes.length && viewer && <li className="faint">No notes yet.</li>}
      </ul>
    </section>
  );
}
