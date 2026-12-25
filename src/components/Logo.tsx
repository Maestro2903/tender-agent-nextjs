/** The Tender desk mark: a box with a smaller box set into its front corner. The lines take the text colour. */
import { css } from "../web/page";

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="logo-mark" style={css(`width:${size}px;height:${size}px`)} aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2 20.66 7 20.66 17 12 22 3.34 17 3.34 7Z M12 6.7 16.59 9.35 16.59 14.65 12 17.3 7.41 14.65 7.41 9.35Z M3.34 7 7.41 9.35 M20.66 7 16.59 9.35 M12 22 12 17.3 M12 12 12 6.7 M12 12 16.59 14.65 M12 12 7.41 14.65" />
      </svg>
    </span>
  );
}
