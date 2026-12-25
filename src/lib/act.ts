"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "./toast";

export type DeleteKind = "tender" | "product" | "document" | "chat" | "award" | "deposit";

/** Sends one change, says what went wrong if it did, and shows the page again with the result. */
export function useAct() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const act = useCallback(
    async <T = { ok: true }>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T | null> => {
      setBusy(true);
      try {
        const form = body instanceof FormData;
        const r = await fetch(path, { method, headers: form ? undefined : { "content-type": "application/json" }, body: form ? body : JSON.stringify(body ?? {}) });
        const d = (await r.json().catch(() => ({}))) as T & { error?: string };
        if (!r.ok) throw new Error(d.error ?? `The server answered ${r.status}`);
        router.refresh();
        return d;
      } catch (e) {
        toast("That was not saved", { text: (e as Error).message, tone: "bad" });
        return null;
      } finally {
        setBusy(false);
      }
    },
    [router],
  );
  /** Deletes at once and offers Undo, instead of asking first. */
  const remove = useCallback(
    async (kind: DeleteKind, ids: string[], what: string, then?: () => void) => {
      if (!(await act("POST", "/api/delete", { kind, ids }))) return false;
      then?.();
      toast(`${what} deleted`, { ms: 8000, action: { label: "Undo", run: async () => void ((await act("POST", "/api/restore", { kind, ids })) && toast(`${what} restored`)) } });
      return true;
    },
    [act],
  );
  return { act, remove, busy };
}
