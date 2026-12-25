import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { css, query, type PageProps } from "@/web/page";

export const metadata: Metadata = { title: "Enter your code · Tender desk" };

export default async function Code(props: PageProps) {
  const wrong = (await query(props)).get("error") === "wrong";
  return (
    <div className="login">
      <form method="post" action="/api/login/code" className="card">
        <div style={css("display:flex;align-items:center;gap:12px")}><Logo size={40} /><div><h1 style={css("font-size:20px")}>Enter your code</h1><p className="small faint">From the authenticator app on your phone</p></div></div>
        {wrong && <div className="notice bad" role="alert">That code is not right. Wait for the next one and try again.</div>}
        <div className="field"><label htmlFor="code">6-digit code</label><input id="code" name="code" type="text" className="codebox" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={20} required autoFocus /><p className="small faint">Lost your phone? Type a recovery code here instead.</p></div>
        <button className="btn primary" type="submit">Sign in</button>
        <Link className="link small" href="/login">Use another login</Link>
      </form>
    </div>
  );
}
