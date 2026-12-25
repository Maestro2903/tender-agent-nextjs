/** Moves a page in and out by the kind of link that was followed (src/lib/motion.ts). It must be the page's outermost element. */
import { type ReactNode, ViewTransition } from "react";

const BY_TYPE = { "nav-forward": "nav-forward", "nav-back": "nav-back", default: "page" };

export function PageMotion({ children }: { children: ReactNode }) {
  return <ViewTransition default="none" enter={BY_TYPE} exit={BY_TYPE}>{children}</ViewTransition>;
}
