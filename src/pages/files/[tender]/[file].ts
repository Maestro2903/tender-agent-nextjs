import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { TenderStore } from "../../../agent/store";

/** Stream a source PDF from storage inline, so `#page=N` opens the browser's PDF viewer at the cited page. */
export const GET: APIRoute = async ({ params, url }) => {
  const store = new TenderStore(env);
  const t = await store.get(params.tender!);
  const doc = t?.documents.find((d) => d.fileId === params.file);
  if (!t || !doc) return new Response("Document not found", { status: 404 });
  const obj = await store.fileStream(doc.key);
  if (!obj) return new Response("Document missing from storage", { status: 404 });
  return new Response(obj.body, {
    headers: {
      "content-type": "application/pdf",
      // inline: the browser's PDF viewer (in a tab or the site's own viewer); ?download=1 saves it instead
      "content-disposition": `${url.searchParams.has("download") ? "attachment" : "inline"}; filename="${t.tenderId}-${doc.fileId}.pdf"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=3600",
      etag: obj.etag,
    },
  });
};
