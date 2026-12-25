import type { Metadata } from "next";
import { Logo } from "@/components/Logo";
import { ChoosePassword } from "@/components/ChoosePassword";
import type { PeopleView } from "@/lib/views";
import { load } from "@/web/backend";
import { css, query, type PageProps } from "@/web/page";

export const metadata: Metadata = { title: "Choose a password · Tender desk" };

export default async function Password(props: PageProps) {
  const first = (await query(props)).get("first") === "1";
  const { me } = await load<PeopleView>("/people");
  return (
    <div className="login">
      <div className="card">
        <div style={css("display:flex;align-items:center;gap:12px")}><Logo size={40} /><div><h1 style={css("font-size:20px")}>{first ? "Choose your password" : "Change your password"}</h1><p className="small faint">{first ? "The one you were given works only this once" : "You are signed out everywhere else"}</p></div></div>
        {me ? <ChoosePassword first={first} /> : <p className="muted">This login&apos;s password is set on the server, not here.</p>}
      </div>
    </div>
  );
}
