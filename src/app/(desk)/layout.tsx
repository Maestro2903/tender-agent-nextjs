import type { ReactNode } from "react";
import { Sidebar } from "@/components/Sidebar";
import type { Shell } from "@/lib/views";
import { load } from "@/web/backend";

/** The frame round every page. It stays mounted, so moving between pages only redraws the page itself. */
export default async function DeskLayout({ children }: { children: ReactNode }) {
  const shell = await load<Shell>("/shell");
  return (
    <div className="shell">
      <Sidebar initial={shell} />
      <div className="panel">{children}</div>
    </div>
  );
}
