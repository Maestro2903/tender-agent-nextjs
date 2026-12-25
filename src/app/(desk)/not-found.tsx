import Link from "next/link";
import { Icon } from "@/components/Icon";

export default function NotFound() {
  return (
    <main className="main"><title>Not found · Tender desk</title><div className="content"><div className="card empty dotted pagestate">
      <span className="glyph"><Icon name="search" size={20} /></span>
      <h1>Not found</h1>
      <p>This tender, run or page does not exist.</p>
      <div className="actions"><Link className="btn" href="/">Back to tenders</Link></div>
    </div></div></main>
  );
}
