import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

export const BACKEND_URL = (process.env.BACKEND_URL ?? "http://localhost:8787").replace(/\/$/, "");

/** A page's data from the backend, as the signed-in person (their cookie goes along). */
export async function load<T>(path: string): Promise<T> {
  const h = await headers();
  const get = () => fetch(`${BACKEND_URL}/data${path}`, {
    headers: { cookie: h.get("cookie") ?? "" },
    cache: "no-store",
    // a sleeping free Render service takes about a minute to answer its first request
    signal: AbortSignal.timeout(110_000),
  });
  // a backend that is restarting refuses connections for a second or two
  let res = await get().catch((e: Error) => (e.name === "TimeoutError" ? Promise.reject(e) : null));
  for (let i = 0; !res && i < 3; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    res = await get().catch((e: Error) => (i === 2 || e.name === "TimeoutError" ? Promise.reject(e) : null));
  }
  if (!res) throw new Error("The backend did not answer");
  if (res.status === 401) redirect(`/login?next=${encodeURIComponent(h.get("x-page") ?? "/")}`);
  if (res.status === 403 && res.headers.get("x-choose-password")) redirect("/password?first=1");
  if (res.status === 403 && res.headers.get("x-no-access")) redirect("/no-access");
  if (res.status === 404) notFound();
  if (!res.ok) throw new Error(`The backend answered HTTP ${res.status}`);
  return (await res.json()) as T;
}
