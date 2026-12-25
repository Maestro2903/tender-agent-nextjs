import { CompanyRecord } from "@/components/CompanyRecord";
import { Flash } from "@/components/Flash";
import { Icon } from "@/components/Icon";
import { Page } from "@/components/Page";
import { since } from "@/lib/format";
import type { CompanyView } from "@/lib/views";
import { load } from "@/web/backend";
import { query, type PageProps } from "@/web/page";

export default async function Route(props: PageProps) {
  const { company: c, updated, docs, viewer } = await load<CompanyView>("/company");
  const sp = await query(props);
  const uploaded = Number(sp.get("uploaded") ?? 0);
  const docError = sp.get("docerror");
  const expiring = [...(c.bis ?? []).map((b) => ({ name: `${b.standard} licence`, till: b.valid_till })), ...(c.certifications ?? []).map((x) => ({ name: x.name, till: x.valid_till }))]
    .map((x) => ({ ...x, days: Math.round((new Date(`${x.till}T23:59:59+05:30`).getTime() - Date.now()) / 86_400_000) }))
    .filter((x) => x.days < 90)
    .sort((a, b) => a.days - b.days);
  return (
    <Page title="Company profile">
      <div className="head">
        <div>
          <h1>Company profile</h1>
          <p>{c.profile?.legal_name || c.name}. Every tender is checked against this record. {updated ? `Last changed by ${updated.by || "someone"} ${since(updated.at)}.` : "This is demo data. Replace it with your own before you bid."}</p>
        </div>
      </div>
      {uploaded > 0 && <Flash title={`${uploaded} document${uploaded === 1 ? "" : "s"} added`} text="The agent can search them now." />}
      {docError && <div className="notice bad" role="alert"><Icon name="alert" /><span>{docError === "none" ? "Choose at least one file to upload." : docError}</span></div>}
      {expiring.length > 0 && <div className="notice warn"><Icon name="clock" /><span>{expiring.slice(0, 3).map((x) => `${x.name} ${x.days < 0 ? "has expired" : `expires in ${x.days} days`}`).join(", ")}{expiring.length > 3 ? ` and ${expiring.length - 3} more` : ""}. Renew, then change the date below.</span></div>}
      <CompanyRecord company={c} docs={docs} viewer={viewer} />
    </Page>
  );
}
