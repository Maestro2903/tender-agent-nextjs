import { PageMotion } from "@/components/PageMotion";

/** The outline of a page while its data comes. The sidebar stays. */
export default function Loading() {
  return (
    <PageMotion>
      <main className="main" aria-busy="true">
        <span className="visually-hidden" role="status">Loading</span>
        <div className="skel-head"><i className="skel" /><i className="skel" /></div>
        <div className="skel-cards">{[0, 1, 2, 3].map((i) => <i key={i} className="skel" />)}</div>
        <div className="skel-table">{[0, 1, 2, 3, 4, 5, 6].map((i) => <i key={i} className="skel" />)}</div>
      </main>
    </PageMotion>
  );
}
