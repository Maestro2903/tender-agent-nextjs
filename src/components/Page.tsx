import type { ReactNode } from "react";
import { PageMotion } from "./PageMotion";
import { PageBehaviour } from "./PageBehaviour";

interface Props {
  title: string;
  /** Table pages: the page fits the window and only the table scrolls (header and filters stay put). */
  fill?: boolean;
  /** Draw the page again when the run in progress ends. */
  reloadOnRunEnd?: boolean;
  children: ReactNode;
}

export function Page({ title, fill = false, reloadOnRunEnd = false, children }: Props) {
  return (
    <PageMotion>
      <main className={`main${fill ? " fill" : ""}`} data-refresh-on-run-end={reloadOnRunEnd ? "" : undefined}>
        <title>{`${title} · Tender desk`}</title>
        <PageBehaviour />
        <div className="content">{children}</div>
      </main>
    </PageMotion>
  );
}
