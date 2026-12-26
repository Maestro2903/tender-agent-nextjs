import Link from "next/link";
import { DateInput } from "@/components/DateInput";
import { FileDrop } from "@/components/FileDrop";
import { GemDrop } from "@/components/GemDrop";
import { BackLink } from "@/components/BackLink";
import { Icon } from "@/components/Icon";
import { Page } from "@/components/Page";
import { query, type PageProps } from "@/web/page";
import { BACK } from "@/lib/motion";

export default async function Route(props: PageProps) {
  const error = (await query(props)).get("error");
  return (
    <Page title="Add a tender">
      <div className="crumbrow"><BackLink href="/" label="tenders" /><nav className="crumbs" aria-label="Breadcrumb"><Link transitionTypes={BACK} href="/">Tenders</Link><Icon name="chevronRight" size={13} /><span>Add a tender</span></nav></div>
      <div className="head narrow">
        <div>
          <h1>Add a tender</h1>
          <p>The agent reads and scores what you add straight away.</p>
        </div>
        <div className="actions"><a className="btn" href="https://bidplus.gem.gov.in/all-bids" target="_blank" rel="noopener"><Icon name="external" size={14} />Find a bid on GeM</a></div>
      </div>
      {error && <div className="notice bad narrow" role="alert"><Icon name="alert" /><span>{error}</span></div>}
      <section className="scard narrow addform" aria-labelledby="gem-h">
        <div className="srow block"><h2 id="gem-h" className="slabel">GeM bids</h2><p className="shint">Nothing to fill in: the number, buyer and closing date come from the PDF.</p><GemDrop /></div>
      </section>
      <h2 className="narrow addor">Any other tender, or a GeM bid with its attachments</h2>
      <form className="scard narrow addform" method="post" action="/api/tenders/add" encType="multipart/form-data">
        <div className="srow block">
          <FileDrop id="files" name="files" accept="application/pdf" hint="Up to 8 files, 24 MB each." />
        </div>
        <div className="srow"><div className="srow-l"><label htmlFor="title">Title</label><span className="shint">What is being bought, as the notice says it</span></div><div className="srow-r"><input id="title" name="title" type="text" required /></div></div>
        <div className="srow"><div className="srow-l"><span className="slabel">From the listing</span><span className="shint">Optional. For a GeM bid the agent reads these from the PDF.</span></div>
          <div className="srow-r idgrid">
            <label className="mini"><span>Buyer</span><input name="buyer" type="text" /></label>
            <label className="mini"><span>Reference number</span><input name="ref" type="text" /></label>
            <div className="mini"><span>Closes (IST)</span><DateInput time name="closes" label="Closes (IST)" /></div>
            <label className="mini"><span>Delivery location</span><input name="location" type="text" /></label>
          </div>
        </div>
        <div className="srow end"><button className="btn primary" type="submit"><span className="spin" aria-hidden="true" />Upload and score</button></div>
      </form>
    </Page>
  );
}
