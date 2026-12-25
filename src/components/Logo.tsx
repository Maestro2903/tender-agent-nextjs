/** The Tender desk mark: a T cut out of a solid tile, its corner turned down like a page. One shape, one colour. */
export const MARK = "M6.5 2h11A4.5 4.5 0 0 1 22 6.5v11a4.5 4.5 0 0 1-4.5 4.5h-11A4.5 4.5 0 0 1 2 17.5v-11A4.5 4.5 0 0 1 6.5 2ZM6.5 7v3.2h3.9V17.5h3.2V13.400l3.9-3.9V7Z";

export function Logo({ size = 28 }: { size?: number }) {
  return <svg className="logo-mark" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d={MARK} /></svg>;
}
