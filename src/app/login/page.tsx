import type { Metadata } from "next";
import { Logo } from "@/components/Logo";
import { PasswordField } from "@/components/PasswordField";
import { css, query, type PageProps } from "@/web/page";

export const metadata: Metadata = { title: "Sign in · Tender desk" };

const ERRORS: Record<string, string> = {
  wrong: "That login ID or password is not right.",
  again: "That took too long. Sign in again.",
  locked: "Too many tries. Wait 15 minutes, then sign in again.",
};

export default async function Login(props: PageProps) {
  const q = await query(props);
  const error = ERRORS[q.get("error") ?? ""];
  return (
    <div className="login">
      <form method="post" action="/api/login" className="card">
        <input type="hidden" name="next" value={q.get("next") ?? "/"} />
        <div style={css("display:flex;align-items:center;gap:12px")}>
          <Logo size={40} />
          <div>
            <h1 style={css("font-size:20px")}>Tender desk</h1>
            <p className="small faint">Demo Furniture Works</p>
          </div>
        </div>
        {error && <div className="notice bad" role="alert" style={css("margin:0")}>{error}</div>}
        <div className="field"><label htmlFor="id">Login ID</label><input id="id" name="id" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus /></div>
        <div className="field"><label htmlFor="password">Password</label><PasswordField /></div>
        <button className="btn primary" type="submit">Sign in</button>
      </form>
    </div>
  );
}
