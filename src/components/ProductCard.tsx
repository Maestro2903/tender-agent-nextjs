/** One of our products on a tender: picture, name, and the facts a bid needs, on the same lines in every card. */
import Link from "next/link";
import type { Product } from "@/agent/kb";
import { inr, int } from "@/lib/format";
import { ProductStage } from "./ProductStage";

export function ProductCard({ product: p }: { product: Product }) {
  const d = p.dimensions_mm;
  return (
    <article className="product">
      <ProductStage product={p} />
      <div className="body">
        <h3><Link href={`/products/${encodeURIComponent(p.id)}`}>{p.name}</Link></h3>
        <p>{p.category}</p>
        <dl>
          <div><dt>Unit price</dt><dd>{inr(p.unit_price_inr[0])} to {inr(p.unit_price_inr[1])}</dd></div>
          <div><dt>Size, mm</dt><dd>{int(d.width)} × {int(d.depth)} × {int(d.height)}</dd></div>
          <div><dt>Capacity</dt><dd>{int(p.monthly_capacity)} a month</dd></div>
        </dl>
      </div>
    </article>
  );
}
