import type { ReactNode } from "react";
import { CanProvider } from "@/components/Can";
import { Sidebar } from "@/components/Sidebar";
import type { Shell } from "@/lib/views";
import { load } from "@/web/backend";

/** The frame round every page. It stays mounted, so moving between pages only redraws the page itself. */
export default async function DeskLayout({ children }: { children: ReactNode }) {
  const shell = await load<Shell>("/shell");
  return (
    <div className="shell">
      <CanProvider can={shell.can ?? []}>
        <Sidebar initial={shell} />
        <div className="panel">{children}</div>
      </CanProvider>
    </div>
  );
}
