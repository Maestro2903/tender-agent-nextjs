import { Page } from "@/components/Page";
import { Prices } from "@/components/Prices";
import type { PricesView } from "@/lib/views";
import { load } from "@/web/backend";
import { query, type PageProps } from "@/web/page";

export default async function Route(props: PageProps) {
  const q = await query(props);
  const { wanted = [], ...view } = await load<PricesView>("/prices");
  return <Page title="Past prices" fill><Prices {...view} wanted={wanted} add={q.get("add")} of={q.get("product")} /></Page>;
}
