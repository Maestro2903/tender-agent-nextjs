/** A product's photo with "View in 3D" (in place) and "Full view" (full screen); see src/lib/viewer.ts. */
import type { Product } from "@/agent/kb";
import { inr, int } from "@/lib/format";
import { Icon } from "./Icon";

export function ProductStage({ product: p }: { product: Product }) {
  const dims = `${p.dimensions_mm.width} × ${p.dimensions_mm.depth} × ${p.dimensions_mm.height}`;
  return (
    <div
      className="stage"
      data-glb={p.glb}
      data-name={p.name}
      data-category={p.category}
      data-dims={dims}
      data-materials={p.materials.join(", ")}
      data-price={`${inr(p.unit_price_inr[0])}–${inr(p.unit_price_inr[1])} a unit`}
      data-capacity={int(p.monthly_capacity)}
      data-standards={p.standards.join(", ")}>
      {p.image ? <img className="poster" src={p.image} alt={p.name} loading="lazy" /> : <span className="nophoto"><Icon name="package" size={28} /></span>}
      {p.glb && <><button className="btn sm view3d" type="button"><Icon name="cube" size={14} />View in 3D</button>
      <button className="iconbtn full3d" type="button" aria-label={`Full view of ${p.name} in 3D`} title="Full view"><Icon name="maximize" size={15} /></button></>}
    </div>
  );
}
