/**
 * What a move between pages means, for the page transitions (Page.tsx, motion.css): into a record, or back out
 * of it. Moves without a type, such as from one sidebar page to another, only fade.
 */
export const FORWARD = ["nav-forward"];
export const BACK = ["nav-back"];
/** A product's picture is the same thing in a list and on its page, so it moves from one to the other. */
export const picture = (productId: string) => `product-${productId}`;
