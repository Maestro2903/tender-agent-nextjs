import type { CSSProperties } from "react";

export interface PageProps<P = object> {
  params: Promise<P>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The page's query as URLSearchParams. */
export async function query(props: Pick<PageProps, "searchParams">): Promise<URLSearchParams> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(await props.searchParams)) for (const x of Array.isArray(v) ? v : [v]) if (x !== undefined) q.append(k, x);
  return q;
}

/** A style string ("margin-top:4px;color:red") as React wants it. */
export function css(text: string): CSSProperties {
  const out: Record<string, string> = {};
  for (const rule of text.split(";")) {
    const i = rule.indexOf(":");
    if (i < 1) continue;
    const name = rule.slice(0, i).trim();
    out[name.startsWith("--") ? name : name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = rule.slice(i + 1).trim();
  }
  return out as CSSProperties;
}
