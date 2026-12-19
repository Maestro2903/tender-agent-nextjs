import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { deleteCompanyDoc } from "../../../../agent/kb/company";

export const POST: APIRoute = async ({ request, redirect }) => {
  const form = await request.formData();
  const id = String(form.get("id") ?? "");
  if (/^cd-[a-z0-9-]+$/.test(id)) await deleteCompanyDoc(env, id);
  return redirect("/company?deleted=1#documents", 303);
};
