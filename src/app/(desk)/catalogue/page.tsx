import { redirect } from "next/navigation";
import { query, type PageProps } from "@/web/page";

/** The old address of the product list. */
export default async function Route(props: PageProps) {
  redirect((await query(props)).get("view") === "company" ? "/company" : "/products");
}
