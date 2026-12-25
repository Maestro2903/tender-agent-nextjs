/** A product's picture. Pressing it opens the 3D view; on the product's own page it also turns in place (src/lib/viewer.ts). */
import { ViewTransition } from "react";
import type { Product } from "@/agent/kb";
import { inr, int } from "@/lib/format";
import { picture } from "@/lib/motion";
import type { Model3d } from "@/lib/viewer";
import { Icon } from "./Icon";

export const model3d = (p: Product): Model3d => ({
  id: p.id, name: p.name, category: p.category, glb: p.glb, image: p.image, size: [p.dimensions_mm.width, p.dimensions_mm.depth, p.dimensions_mm.height],
  materials: p.materials, price: `${inr(p.unit_price_inr[0])} to ${inr(p.unit_price_inr[1])}`, capacity: `${int(p.monthly_capacity)} a month`, standards: p.standards,
});

/** `turn`: with a button that turns the model in place. `all`: every product the 3D view can go through; otherwise those on the page.
 *  `moves`: the picture travels to and from the product's page; only once per product on a page. */
export function ProductStage({ product: p, turn = false, moves = false, all }: { product: Product; turn?: boolean; moves?: boolean; all?: Product[] }) {
  const has = !!p.glb;
  const img = <img className="poster" src={p.image} alt={p.name} loading={turn ? "eager" : "lazy"} />;
  return (
    <div className="stage" data-model={has ? JSON.stringify(model3d(p)) : undefined}>
      {p.image ? (moves ? <ViewTransition name={picture(p.id)} default="none" share="picture">{img}</ViewTransition> : img) : <span className="nophoto"><Icon name="package" size={28} /></span>}
      {has && <button className="full3d" type="button" aria-label={`Open ${p.name} in 3D`}><span><Icon name={turn ? "maximize" : "cube"} size={14} />{turn ? "Full view" : "3D"}</span></button>}
      {has && turn && <button className="btn sm view3d" type="button"><Icon name="cube" size={14} />Turn in 3D</button>}
      {all && <script type="application/json" data-models dangerouslySetInnerHTML={{ __html: JSON.stringify(all.filter((x) => x.glb).map(model3d)).replace(/</g, "\\u003c") }} />}
    </div>
  );
}
