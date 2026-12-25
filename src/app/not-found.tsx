import Link from "next/link";
import { css } from "@/web/page";

export default function NotFound() {
  return (
    <div style={css("min-height:100vh;display:grid;place-content:center;justify-items:center;gap:12px;text-align:center;padding:24px")}>
      <title>Not found · Tender desk</title>
      <h1>Not found</h1>
      <p className="muted">This tender, run or page does not exist.</p>
      <Link className="btn primary" href="/">Back to tenders</Link>
    </div>
  );
}
