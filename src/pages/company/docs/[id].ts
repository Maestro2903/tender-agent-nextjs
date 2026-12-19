import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getCompanyDoc } from "../../../agent/kb/company";
import { files } from "../../../agent/files";

/** Open a company document inline (PDFs in the browser's viewer). */
export const GET: APIRoute = async ({ params }) => {
  const doc = await getCompanyDoc(env, params.id!);
  if (!doc) return new Response("Document not found", { status: 404 });
  const obj = await files(env).stream(`company/${doc.id}`);
  if (!obj) return new Response("Document missing from storage", { status: 404 });
  return new Response(obj.body, {
    headers: {
      "content-type": doc.mime,
      "content-disposition": `inline; filename="${doc.name.replace(/"/g, "")}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=600",
    },
  });
};
