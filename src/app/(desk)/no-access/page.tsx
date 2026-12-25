import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Page } from "@/components/Page";

export default function Route() {
  return (
    <Page title="No access">
      <div className="card empty dotted"><span className="glyph"><Icon name="lock" size={20} /></span><h2>Your role does not include this page</h2><p>Ask an admin if you need it. They can change it under Settings, Roles.</p><div className="actions"><Link className="btn primary" href="/">Go to Tenders</Link></div></div>
    </Page>
  );
}
