import { Icon, type IconName } from "@/components/Icon";
import { TrashRow } from "@/components/ListActions";
import { Page } from "@/components/Page";
import { since, tidyTitle } from "@/lib/format";
import type { TrashView } from "@/lib/views";
import { load } from "@/web/backend";

const KIND: Record<TrashView["items"][number]["kind"], { label: string; icon: IconName }> = {
  tender: { label: "Tender", icon: "board" },
  product: { label: "Product", icon: "package" },
  document: { label: "Company document", icon: "file" },
  award: { label: "Past price", icon: "banknote" },
  chat: { label: "Chat", icon: "message" },
  deposit: { label: "Deposit", icon: "shield" },
};

export default async function Route() {
  const { items, viewer } = await load<TrashView>("/trash");
  return (
    <Page title="Trash" fill>
      <div className="head"><div><h1>Trash</h1><p>Hidden from every list and from the agent. Deleted tenders and products stay here, so a later run does not bring them back.</p></div></div>
      {items.length ? (
        <div className="card table-card scrollcard"><div className="table-wrap flush scrollbody"><table className="cards">
          <thead><tr><th>Item</th><th>Kind</th><th>Deleted</th>{!viewer && <th aria-label="Actions" />}</tr></thead>
          <tbody>{items.map((x) => <tr key={`${x.kind}${x.id}`}><td><b className="strong">{tidyTitle(x.title).slice(0, 110)}</b><div className="tiny faint">{x.kind === "document" ? "" : x.note}</div></td><td data-label="Kind"><span className="kindcell"><Icon name={KIND[x.kind].icon} size={14} />{KIND[x.kind].label}</span></td><td className="nowrap" data-label="Deleted">{since(x.at)}</td>{!viewer && <td className="num rowact"><TrashRow kind={x.kind} id={x.id} title={x.title} /></td>}</tr>)}</tbody>
        </table></div></div>
      ) : <div className="card empty dotted"><span className="glyph"><Icon name="trash" size={20} /></span><h2>Nothing deleted</h2><p>Tenders, products, documents, past prices, deposits and chats you delete can be restored from here.</p></div>}
    </Page>
  );
}
