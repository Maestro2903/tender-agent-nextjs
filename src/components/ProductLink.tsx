"use client";
/** A link to a product that loads the page when the pointer reaches it, so the picture can travel there at the click. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { FORWARD } from "@/lib/motion";

export function ProductLink({ id, children }: { id: string; children: ReactNode }) {
  const router = useRouter();
  const href = `/products/${encodeURIComponent(id)}`;
  return <Link href={href} transitionTypes={FORWARD} onPointerEnter={() => router.prefetch(href, { kind: "full" })}>{children}</Link>;
}
