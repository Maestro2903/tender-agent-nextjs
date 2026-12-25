import { Bids, type BidTab } from "@/components/Bids";
import { Page } from "@/components/Page";
import { GROUPS } from "@/lib/bids";
import type { BidsView } from "@/lib/views";
import { load } from "@/web/backend";
import { query, type PageProps } from "@/web/page";

export default async function Route(props: PageProps) {
  const asked = (await query(props)).get("tab"), tab: BidTab = GROUPS.find((g) => g.id === asked)?.id ?? "all";
  return <Page title="Bids" fill><Bids key={tab} {...(await load<BidsView>("/bids"))} tab={tab} /></Page>;
}
