import Link from "next/link";
import { BackLink } from "@/components/BackLink";
import { Icon } from "@/components/Icon";
import { OrderPage } from "@/components/OrderPage";
import { Page } from "@/components/Page";
import { RecordNav } from "@/components/RecordNav";
import { BACK } from "@/lib/motion";
import type { OrderView } from "@/lib/views";
import { load } from "@/web/backend";
import type { PageProps } from "@/web/page";

export default async function Route(props: PageProps<{ id: string }>) {
  const { id } = await props.params;
  const view = await load<OrderView>(`/orders/${encodeURIComponent(decodeURIComponent(id))}`), t = view.tender;
  return (
    <Page title={`Order, ${t.title}`}>
      <div className="crumbrow"><BackLink href="/orders" label="the list" record={{ base: "/orders", id: t.id }} /><nav className="crumbs" aria-label="Breadcrumb"><Link transitionTypes={BACK} href="/orders">Orders</Link><Icon name="chevronRight" size={13} /><span>{view.order?.order_no || t.ref}</span></nav><RecordNav base="/orders" id={t.id} ids={view.ids} noun="order" /></div>
      <OrderPage key={t.id} {...view} />
    </Page>
  );
}
