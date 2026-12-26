/**
 * How a dialog goes away. React takes it off the page at once, whoever closes it, so a picture of it, which cannot be
 * clicked or read out, plays the way out in its place: a box fades, a panel slides to its side, on a phone all go down.
 */
export function leaving(d: HTMLDialogElement) {
  if (!d.open || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const ghost = document.createElement("div"), home = d.parentElement;
  ghost.className = `goingout ${d.className}`;
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  ghost.append(...[...d.children].map((c) => c.cloneNode(true)));
  for (const e of ghost.querySelectorAll("[id], [name]")) { e.removeAttribute("id"); e.removeAttribute("name"); }
  const tops = [...d.querySelectorAll("*")].filter((e) => e.scrollTop > 0).map((e) => [[...d.querySelectorAll("*")].indexOf(e), e.scrollTop]);
  queueMicrotask(() => {
    if (d.isConnected && d.open) return; // it is still there: React only looked twice
    (home?.isConnected ? home : document.body).append(ghost);
    const all = ghost.querySelectorAll("*");
    for (const [i, top] of tops) all[i]?.scrollTo(0, top);
    setTimeout(() => ghost.remove(), 220);
  });
}
