import Link from "next/link";
import { BackLink } from "@/components/BackLink";
import { BidPage } from "@/components/BidPage";
import { Icon } from "@/components/Icon";
import { Page } from "@/components/Page";
import { RecordNav } from "@/components/RecordNav";
import { BACK } from "@/lib/motion";
import type { BidView } from "@/lib/views";
import { load } from "@/web/backend";
import type { PageProps } from "@/web/page";

export default async function Route(props: PageProps<{ id: string }>) {
  const { id } = await props.params;
  const view = await load<BidView>(`/bids/${encodeURIComponent(decodeURIComponent(id))}`), t = view.tender;
  return (
    <Page title={`Bid, ${t.title}`}>
      <div className="crumbrow"><BackLink href="/bids" label="the list" record={{ base: "/bids", id: t.id }} /><nav className="crumbs" aria-label="Breadcrumb"><Link transitionTypes={BACK} href="/bids">Bids</Link><Icon name="chevronRight" size={13} /><span>{t.ref}</span></nav><RecordNav base="/bids" id={t.id} ids={view.ids} noun="bid" /></div>
      <BidPage key={t.id} {...view} />
    </Page>
  );
}
