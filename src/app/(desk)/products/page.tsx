import { cookies } from "next/headers";
import { Page } from "@/components/Page";
import { Products } from "@/components/Products";
import type { ProductsView } from "@/lib/views";
import { load } from "@/web/backend";

export default async function Route() {
  const { products, tenders, viewer } = await load<ProductsView>("/products");
  const view = (await cookies()).get("td_products")?.value === "grid" ? "grid" : "table";
  return <Page title="Products" fill><Products products={products} tenders={tenders} viewer={viewer} view={view} /></Page>;
}
