"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Product } from "@/agent/kb";
import { useAct } from "@/lib/act";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { ProductSheet } from "./ProductSheet";

export function ProductActions({ product }: { product: Product }) {
  const { remove } = useAct();
  const router = useRouter();
  const [mode, setMode] = useState<"edit" | "copy" | null>(null);
  return (
    <div className="rec-actions">
      <button type="button" className="btn" onClick={() => setMode("edit")}><Icon name="pencil" size={14} />Edit</button>
      <Menu label="More actions" className="btn icononly" items={[
        { label: "Duplicate", icon: "copy", run: () => setMode("copy") },
        { label: "Delete", icon: "trash", danger: true, run: () => void remove("product", [product.id], product.name, () => router.push("/products")) },
      ]} />
      {mode && <ProductSheet key={mode} mode={mode} base={product} close={() => setMode(null)} saved={(id) => mode === "copy" && router.push(`/products/${encodeURIComponent(id)}`)} />}
    </div>
  );
}
