import Link from "next/link";
import { FileDrop } from "@/components/FileDrop";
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
          <p>Upload the bid PDF and the agent reads and scores it straight away.</p>
        </div>
        <div className="actions"><a className="btn" href="https://bidplus.gem.gov.in/all-bids" target="_blank" rel="noopener"><Icon name="external" size={14} />Find a bid on GeM</a></div>
      </div>
      {error && <div className="notice bad narrow" role="alert"><Icon name="alert" /><span>{error}</span></div>}
      <form className="scard narrow addform" method="post" action="/api/tenders/add" encType="multipart/form-data">
        <div className="srow block">
          <FileDrop id="files" name="files" accept="application/pdf" hint="Up to 8 files, 24 MB each. Scanned pages without text are flagged for a person." />
        </div>
        <div className="srow"><div className="srow-l"><label htmlFor="title">Title</label></div><div className="srow-r"><input id="title" name="title" type="text" required placeholder="Supply of hostel furniture for Government ITI, Salem" /></div></div>
        <div className="srow"><div className="srow-l"><span className="slabel">From the listing</span><span className="shint">Optional. For a GeM bid the agent reads these from the PDF.</span></div>
          <div className="srow-r idgrid">
            <label className="mini"><span>Buyer</span><input name="buyer" type="text" placeholder="Department or office" /></label>
            <label className="mini"><span>Reference number</span><input name="ref" type="text" /></label>
            <label className="mini"><span>Closes (IST)</span><input name="closes" type="datetime-local" /></label>
            <label className="mini"><span>Delivery location</span><input name="location" type="text" placeholder="City or state" /></label>
          </div>
        </div>
        <div className="srow end"><button className="btn primary" type="submit"><span className="spin" aria-hidden="true" />Upload and score</button></div>
      </form>
    </Page>
  );
}
