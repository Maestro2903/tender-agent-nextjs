"use client";
/** Small actions on list rows: chats, notifications, bid results, and Trash. */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type DeleteKind, useAct } from "@/lib/act";
import { confirmDialog } from "@/lib/confirm";
import { toast } from "@/lib/toast";
import { FieldForm } from "./FieldForm";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { Sheet } from "./Sheet";

export function ChatMenu({ thread, title, open }: { thread: string; title: string; open: boolean }) {
  const { act, remove, busy } = useAct();
  const router = useRouter();
  const [naming, setNaming] = useState(false);
  return (
    <>
      <Menu label={`Actions for ${title}`} items={[{ label: "Rename", icon: "pencil", run: () => setNaming(true) }, { label: "Delete chat", icon: "trash", danger: true, run: () => void remove("chat", [thread], "Chat", () => open && router.push("/ask")) }]} />
      {naming && (
        <Sheet title="Rename chat" close={() => setNaming(false)}>
          <FieldForm fields={[{ k: "title", label: "Name", type: "text", required: true }]} values={{ title }} busy={busy} cancel={() => setNaming(false)} save={async (_, all) => {
            const ok = !!(await act("PATCH", `/api/chats/${thread}`, all));
            if (ok) setNaming(false);
            return ok;
          }} />
        </Sheet>
      )}
    </>
  );
}

export function NoteMenu({ id, read }: { id: number; read: boolean }) {
  const { act } = useAct();
  return <Menu label="Notification actions" items={[
    { label: read ? "Mark as unread" : "Mark as read", icon: read ? "bell" : "check", run: () => void act("PATCH", `/api/notifications/${id}`, { read: !read }) },
    { label: "Delete", icon: "trash", danger: true, run: async () => void ((await act("DELETE", "/api/notifications", { ids: [id] })) && toast("Notification deleted")) },
  ]} />;
}
export function ClearRead({ n }: { n: number }) {
  const { act, busy } = useAct();
  return <button className="btn" type="button" disabled={busy} onClick={async () => {
    if (!(await confirmDialog({ title: `Delete ${n} read notification${n === 1 ? "" : "s"}?`, text: "The runs and tenders they are about stay.", action: "Delete", danger: true }))) return;
    if (await act("DELETE", "/api/notifications")) toast("Read notifications deleted");
  }}><Icon name="trash" size={14} />Clear read</button>;
}

export function BidMenu({ id, tenderId, outcome, submitted }: { id: string; tenderId: string; outcome: string | null; submitted: boolean }) {
  const { act } = useAct();
  const set = (o: "won" | "lost" | null) => async () => {
    const d = await act<{ kept: boolean }>("POST", `/api/bids/${id}/outcome`, { outcome: o });
    if (!d) return;
    if (!o) return toast("Result cleared");
    toast(`Marked as ${o}`, d.kept ? { text: "Your price is kept under Past prices.", ms: 9000, action: { label: "Add the order", href: `/tenders/${encodeURIComponent(tenderId)}#order` } } : { text: "Keep the winning price for next time.", ms: 9000, action: { label: "Add price", href: `/prices?add=${encodeURIComponent(tenderId)}` } });
  };
  return <Menu label="Bid actions" items={[
    { label: "Open tender", icon: "file", href: `/tenders/${encodeURIComponent(tenderId)}#bid` },
    submitted && outcome !== "won" && { label: "Mark as won", icon: "trophy", run: set("won") },
    submitted && outcome !== "lost" && { label: "Mark as lost", icon: "x", run: set("lost") },
    outcome === "won" && { label: "Open order", icon: "truck", href: `/tenders/${encodeURIComponent(tenderId)}#order` },
    submitted && !!outcome && { label: "Clear the result", icon: "undo", run: set(null) },
  ]} />;
}

export function TrashRow({ kind, id, title }: { kind: DeleteKind; id: string; title: string }) {
  const { act, busy } = useAct();
  return (
    <span className="trashact">
      <button className="btn sm" type="button" disabled={busy} onClick={async () => (await act("POST", "/api/restore", { kind, ids: [id] })) && toast("Restored", { text: title.slice(0, 80) })}><Icon name="undo" size={13} />Restore</button>
      {(kind === "document" || kind === "chat") && <button className="btn sm ghost" type="button" disabled={busy} onClick={async () => {
        if (!(await confirmDialog({ title: "Delete it for good?", text: `“${title.slice(0, 80)}” cannot be brought back after this.`, action: "Delete forever", danger: true }))) return;
        if (await act("POST", "/api/purge", { kind, ids: [id] })) toast("Deleted for good");
      }}>Delete forever</button>}
    </span>
  );
}
