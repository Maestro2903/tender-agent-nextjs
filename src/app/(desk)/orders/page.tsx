import { Orders } from "@/components/Orders";
import { Page } from "@/components/Page";
import type { OrdersView } from "@/lib/views";
import { load } from "@/web/backend";
import { query, type PageProps } from "@/web/page";

export default async function Route(props: PageProps) {
  const tab = (await query(props)).get("tab") === "deposits" ? "deposits" : "orders";
  return <Page title="Orders" fill><Orders key={tab} {...(await load<OrdersView>("/orders"))} tab={tab} /></Page>;
}
