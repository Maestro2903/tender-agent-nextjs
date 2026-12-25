import { App } from "../../components/App";
import { Icon } from "../../components/Icon";
import type { ShellView } from "../../lib/views";
import { load } from "../../web/backend";
import { query, type PageProps } from "../../web/page";

export default async function Page(props: PageProps) {
  const { shell } = await load<ShellView>("/shell");
  const error = (await query(props)).get("error");
  return (
    <App shell={shell} title="Add a tender" nav="add">
      <div className="head">
        <div>
          <h1>Add a tender</h1>
          <p>The agent reads and scores it straight away.</p>
        </div>
      </div>
      {error && <div className="notice bad" role="alert"><Icon name="alert" /><span>{error}</span></div>}
      <div className="settings">
        <section className="card setting">
          <header>
            <h2>From GeM</h2>
            <p>GeM asks for a CAPTCHA, so a person downloads the bid.</p>
          </header>
          <div className="fields">
            <p className="small muted">Find the bid on GeM, save its PDF, then upload it here. The agent reads the bid number, buyer, dates and quantity from it.</p>
            <div><a className="btn" href="https://bidplus.gem.gov.in/all-bids" target="_blank" rel="noopener"><Icon name="external" size={15} />Open GeM</a></div>
          </div>
        </section>

        <form className="card setting" method="post" action="/api/tenders/add" encType="multipart/form-data">
          <header>
            <h2>Upload the PDFs</h2>
            <p>For tenders from GeM, other portals or sent by email. Scanned pages without a text layer are flagged for a person to read.</p>
          </header>
          <div className="fields">
            <div className="field">
              <label htmlFor="title">Title</label>
              <input id="title" name="title" type="text" required placeholder="Supply of hostel furniture for Government ITI, Salem" />
            </div>
            <div className="row-3">
              <div className="field"><label htmlFor="buyer">Buyer</label><input id="buyer" name="buyer" type="text" placeholder="Department or office" /></div>
              <div className="field"><label htmlFor="ref">Reference no</label><input id="ref" name="ref" type="text" placeholder="Optional" /></div>
              <div className="field"><label htmlFor="closes">Closes (IST)</label><input id="closes" name="closes" type="datetime-local" /></div>
            </div>
            <div className="field"><label htmlFor="location">Delivery location</label><input id="location" name="location" type="text" placeholder="City or state" /></div>
            <div className="field">
              <label htmlFor="files">Tender PDFs</label>
              <input id="files" name="files" type="file" accept="application/pdf" multiple required />
              <span className="hint">Up to 8 files, 24 MB each.</span>
            </div>
            <div><button className="btn primary" type="submit"><span className="spin" aria-hidden="true"></span><Icon name="upload" size={15} />Upload and score</button></div>
          </div>
        </form>
      </div>
    </App>
  );
}
