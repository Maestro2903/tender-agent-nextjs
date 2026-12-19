import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { addCompanyDoc } from "../../../../agent/kb/company";

const MAX_BYTES = 20 * 1024 * 1024;

/** Upload company documents (PDF or text). Their text becomes passages the Ask agent can search. */
export const POST: APIRoute = async ({ request, locals, redirect }) => {
  const form = await request.formData();
  const kind = String(form.get("kind") ?? "other");
  const uploads = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 10);
  if (!uploads.length) return redirect("/company?docerror=none#documents", 303);
  let added = 0;
  const failed: string[] = [];
  for (const f of uploads) {
    if (f.size > MAX_BYTES) {
      failed.push(`${f.name} is over 20 MB`);
      continue;
    }
    try {
      await addCompanyDoc(env, { name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) }, kind, locals.user ?? "");
      added++;
    } catch (e) {
      failed.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const q = new URLSearchParams({ uploaded: String(added), ...(failed.length ? { docerror: failed.join("; ").slice(0, 300) } : {}) });
  return redirect(`/company?${q}#documents`, 303);
};
