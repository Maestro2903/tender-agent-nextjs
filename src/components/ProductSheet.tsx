"use client";
/** Add, change or copy one product. */
import { useRef, useState } from "react";
import type { Product } from "@/agent/kb";
import { useAct } from "@/lib/act";
import { PRODUCT } from "@/lib/company-schema";
import { toast } from "@/lib/toast";
import { FieldForm, type Values } from "./FieldForm";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";

const toValues = (p: Product | undefined, seg: string): Values => p
  ? { name: p.name, category: p.category, segment: p.segment, monthly_capacity: p.monthly_capacity, price_low: p.unit_price_inr[0], price_high: p.unit_price_inr[1], width: p.dimensions_mm.width, depth: p.dimensions_mm.depth, height: p.dimensions_mm.height, standards: p.standards, materials: p.materials, specs: p.specs, keywords: p.keywords }
  : { segment: seg, standards: [], materials: [], specs: [], keywords: [] };

export function ProductSheet({ mode, base, segment = "", close, saved }: { mode: "add" | "edit" | "copy"; base?: Product; segment?: string; close: () => void; saved?: (id: string) => void }) {
  const { act, busy } = useAct();
  const [photo, setPhoto] = useState<File | null>(null);
  const [id, setId] = useState(mode === "edit" ? base?.id : undefined);
  const dirty = useRef(false);
  return (
    <Sheet side title={mode === "edit" ? "Edit product" : mode === "copy" ? "Duplicate product" : "Add product"} about="Tenders are matched by its names and specifications, and priced from its price range." close={close} dirty={() => dirty.current}>
      <FieldForm
        fields={PRODUCT}
        values={{ ...toValues(base, segment), ...(mode === "copy" ? { name: `${base!.name} (copy)` } : {}) }}
        busy={busy}
        label={mode === "edit" ? "Save" : "Add product"}
        onDirty={(d) => (dirty.current = d)}
        cancel={close}
        save={async (_, all) => {
          const r = await act<{ id: string }>("POST", "/api/products", { ...all, id, copyOf: mode === "copy" ? base!.id : undefined });
          if (!r) return false;
          if (photo) {
            const body = new FormData();
            body.set("photo", photo);
            if (!(await act("POST", `/api/products/${r.id}/photo`, body))) {
              setId(r.id); // the product is saved; only the photo needs another try
              return false;
            }
          }
          toast(mode === "edit" ? "Product saved" : "Product added", { text: "New runs match against it. Use Score again on a tender to recheck it." });
          close();
          saved?.(r.id);
          return true;
        }}
        extra={
          <div className="ffield">
            <span className="flabel">Photo<small>Optional</small></span>
            <div className="photopick">
              {(photo || base?.image) && <img src={photo ? URL.createObjectURL(photo) : base!.image} alt="" />}
              <label className="btn sm"><Icon name="upload" size={13} />{photo || base?.image ? "Change" : "Choose a photo"}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} /></label>
              <small>{photo ? photo.name : `PNG, JPEG or WebP, up to 5 MB${base?.glb ? ". A new photo replaces the 3D model" : ""}`}</small>
            </div>
          </div>
        }
      />
    </Sheet>
  );
}
