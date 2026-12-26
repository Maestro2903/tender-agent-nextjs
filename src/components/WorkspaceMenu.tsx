"use client";
/** Whose workspace this is, and what belongs to the company and not to one person. */
import { Logo } from "./Logo";
import { SideLink, SideMenu } from "./SideMenu";

export function WorkspaceMenu({ company, can }: { company: string; can: string[] }) {
  return (
    <SideMenu label="Company" mark={<Logo size={34} />} name={company} note={company === "Tender desk" ? "Government tenders" : "Tender desk"}>
      {(close) => <>
        {can.includes("company.see") && <SideLink href="/company" icon="building" close={close}>Company profile</SideLink>}
        {can.includes("people") && <SideLink href="/settings/people" icon="user" close={close}>People and roles</SideLink>}
        {can.includes("settings.see") && <SideLink href="/settings" icon="settings" close={close}>Settings</SideLink>}
        <SideLink href="/trash" icon="trash" close={close}>Trash</SideLink>
      </>}
    </SideMenu>
  );
}
