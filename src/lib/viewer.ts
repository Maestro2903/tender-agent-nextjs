/**
 * 3D product models. A picture shows first, so pages stay light; three.js (scene3d.ts) loads when someone asks.
 *   "Turn in 3D"  swaps the picture for a model you can turn, in place.
 *   Full view     a window that works like Blender's viewport: axis ball, floor grid, wire / solid / material,
 *                 flat or perspective, and Blender's number keys; plus back and forward through the products,
 *                 the sizes drawn on the model, and AR on phones (Google's model-viewer, for that alone).
 */
import { typing } from "./keys";
import type { Scene3d, Shading, View } from "./scene3d";

export interface Model3d {
  id: string;
  name: string;
  category: string;
  glb: string;
  image: string;
  size: [number, number, number]; // width, depth, height in mm
  materials: string[];
  price: string;
  capacity: string;
  standards: string[];
}

const engine = () => import("./scene3d");
const dark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const icon = (d: string) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ball = '<circle cx="12" cy="12" r="8.5"/>';
const I = {
  prev: icon('<path d="m15 18-6-6 6-6"/>'),
  next: icon('<path d="m9 18 6-6-6-6"/>'),
  close: icon('<path d="M18 6 6 18M6 6l12 12"/>'),
  full: icon('<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>'),
  panel: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>'),
  turn: icon('<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>'),
  sizes: icon('<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2"/>'),
  grid: icon('<path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>'),
  flat: icon('<path d="M12 3 4 7.5v9L12 21l8-4.500v-9L12 3Z"/><path d="M4 7.500 12 12l8-4.500M12 12v9"/>'),
  plus: icon('<path d="M5 12h14M12 5v14"/>'),
  minus: icon('<path d="M5 12h14"/>'),
  frame: icon('<path d="M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4"/><circle cx="12" cy="12" r="2.500"/>'),
  wire: icon(`${ball}<ellipse cx="12" cy="12" rx="3.500" ry="8.500"/><path d="M3.500 12h17"/>`),
  solid: icon(`${ball}<circle cx="12" cy="12" r="8.500" fill="currentColor" stroke="none" opacity="0.850"/>`),
  material: icon(`${ball}<path d="M12 3.500a8.500 8.500 0 0 1 0 17Z" fill="currentColor" stroke="none"/>`),
};
const mm = (n: number) => new Intl.NumberFormat("en-IN").format(n);
const SHADES: [Shading, string][] = [["wire", "Wireframe"], ["solid", "Solid"], ["material", "Material"]];
/** Blender's number keys; with Ctrl the opposite side, as there. */
const KEYS: Record<string, [View, View]> = { "1": ["Front", "Back"], "3": ["Right", "Left"], "7": ["Top", "Bottom"], "0": ["Angle", "Angle"], home: ["Angle", "Angle"] };
/** The axis ball: Blender's names and colours, X across, Y back, Z up. */
const AXES: { k: "x" | "y" | "z"; sign: 1 | -1; view: View }[] = [
  { k: "x", sign: 1, view: "Right" }, { k: "x", sign: -1, view: "Left" }, { k: "y", sign: 1, view: "Back" },
  { k: "y", sign: -1, view: "Front" }, { k: "z", sign: 1, view: "Top" }, { k: "z", sign: -1, view: "Bottom" },
];

/** AR needs its own viewer: load it out of sight on touch devices, and offer it only if the device can. */
let ar: Promise<unknown> | null = null;
function roomView(host: HTMLElement, m: Model3d, button: HTMLElement): void {
  button.hidden = true;
  if (!matchMedia("(pointer: coarse)").matches) return;
  ar ??= new Promise((done, fail) => {
    const s = Object.assign(document.createElement("script"), { type: "module", src: "https://cdn.jsdelivr.net/npm/@google/model-viewer@4.4.0/dist/model-viewer.min.js", onload: done, onerror: fail });
    document.head.appendChild(s);
  });
  ar.then(() => {
    host.querySelector("model-viewer")?.remove();
    const mv = document.createElement("model-viewer") as HTMLElement & { canActivateAR?: boolean; activateAR(): void };
    for (const [k, v] of Object.entries({ src: m.glb, ar: "", "ar-modes": "webxr scene-viewer quick-look", "ar-scale": "fixed", "aria-hidden": "true" })) mv.setAttribute(k, v);
    mv.addEventListener("load", () => {
      button.hidden = !mv.canActivateAR;
      button.onclick = () => mv.activateAR();
    });
    host.appendChild(mv);
  }, () => { ar = null; });
}

function openFull(models: Model3d[], start: number) {
  let at = start, scene: Scene3d | null = null, shade: Shading = "material";
  const on = { rotate: !matchMedia("(prefers-reduced-motion: reduce)").matches, sizes: false, grid: true, flat: false };
  const many = models.length > 1;
  const btn = (act: string, label: string, key: string, svg: string, text = "") => `<button type="button" data-v3d="${act}" aria-label="${label}" title="${label}${key ? ` (${key})` : ""}">${svg}${text && `<span>${text}</span>`}</button>`;
  const dialog = document.createElement("dialog");
  dialog.className = "viewer3d";
  dialog.setAttribute("aria-label", "Product in 3D");
  dialog.innerHTML = `
    <header class="v3d-top">
      ${many ? `<div class="v3d-nav">${btn("prev", "Previous product", "[", I.prev)}${btn("next", "Next product", "]", I.next)}</div>` : ""}
      <div class="v3d-title"><b></b><span></span></div>
      ${many ? '<small class="v3d-count"></small>' : ""}
      <button class="iconbtn" type="button" data-v3d="panel" aria-label="Show or hide the details" title="Show or hide the details (N)">${I.panel}</button>
      <button class="iconbtn" type="button" data-v3d="fullscreen" aria-label="Fill the screen" title="Fill the screen (F)">${I.full}</button>
      <button class="iconbtn" type="button" data-v3d="close" aria-label="Close" title="Close (Esc)">${I.close}</button>
    </header>
    <div class="v3d-body">
      <div class="v3d-stage" tabindex="-1">
        <div class="v3d-canvas"></div>
        <svg class="v3d-lines" aria-hidden="true">${"<line/><circle r='3'/><circle r='3'/>".repeat(3)}</svg>
        ${'<span class="v3d-size"></span>'.repeat(3)}
        <div class="v3d-info" aria-live="polite"><b></b><span></span></div>
        <div class="v3d-shade" role="group" aria-label="Shading">${SHADES.map(([s, label]) => `<button type="button" data-shade="${s}" aria-label="${label}" title="${label} (Z)">${I[s]}</button>`).join("")}</div>
        <div class="v3d-side-tools">
          <svg class="v3d-axes" viewBox="-46 -46 92 92" role="group" aria-label="Views"></svg>
          <div class="v3d-tools">${btn("in", "Zoom in", "+", I.plus)}${btn("out", "Zoom out", "−", I.minus)}${btn("home", "See all of it", "Home", I.frame)}${btn("flat", "Flat view, without perspective", "5", I.flat)}${btn("grid", "Floor grid", "G", I.grid)}</div>
        </div>
        <div class="v3d-bar" role="toolbar" aria-label="Views">
          <div class="v3d-views">${[["Angle", "0"], ["Front", "1"], ["Right", "3"], ["Top", "7"]].map(([v, k]) => `<button type="button" data-view="${v}" title="${v} (${k})">${v === "Right" ? "Side" : v}</button>`).join("")}</div>
          ${btn("rotate", "Turn by itself", "Space", I.turn, "Turn")}${btn("sizes", "Show the sizes", "S", I.sizes, "Sizes")}
          <button type="button" class="v3d-ar" hidden>In your room</button>
        </div>
      </div>
      <aside class="v3d-side"></aside>
    </div>
    ${many ? `<div class="v3d-strip" role="group" aria-label="Products">${models.map((m, i) => `<button type="button" data-go="${i}" aria-label="${esc(m.name)}" title="${esc(m.name)}"><img src="${esc(m.image)}" alt="" loading="lazy"></button>`).join("")}</div>` : ""}`;
  const $ = <E extends Element>(s: string) => dialog.querySelector<E>(s)!;
  const canvas = $<HTMLElement>(".v3d-canvas"), lines = [...$(".v3d-lines").children], labels = [...dialog.querySelectorAll<HTMLElement>(".v3d-size")], axes = $<SVGSVGElement>(".v3d-axes");
  let view: View | "" = "";

  const paint = () => {
    for (const k of ["rotate", "sizes", "grid", "flat"] as const) $(`[data-v3d="${k}"]`).setAttribute("aria-pressed", String(on[k]));
    dialog.querySelectorAll<HTMLElement>("[data-shade]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.shade === shade)));
    dialog.querySelectorAll<HTMLElement>("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === view)));
    $(".v3d-info b").textContent = `${view && view !== "Angle" ? view : "User"} ${on.flat ? "Orthographic" : "Perspective"}`;
    $(".v3d-lines").toggleAttribute("hidden", !on.sizes);
    labels.forEach((l) => (l.hidden = !on.sizes));
  };
  const apply = () => {
    scene?.setTurning(on.rotate);
    scene?.setGrid(on.grid);
    scene?.setFlat(on.flat);
    scene?.setShading(shade);
    paint();
  };
  const look = (v: View) => {
    on.rotate = false;
    view = v;
    apply();
    scene?.look(v);
  };

  // The axis ball is made of buttons, so it also works from the keyboard and for screen readers.
  axes.innerHTML = `<circle class="hub" r="44"/>${AXES.map(({ k, sign, view: v }, i) => `<g data-axis="${i}" class="ax-${k}${sign > 0 ? "" : " neg"}" data-look="${v}" role="button" tabindex="0" aria-label="${v} view">${sign > 0 ? "<line/>" : ""}<circle r="${sign > 0 ? 9 : 7}"/>${sign > 0 ? `<text dy="3.600">${k.toUpperCase()}</text>` : ""}<title>${v}</title></g>`).join("")}`;
  const marks = [...axes.querySelectorAll<SVGGElement>("[data-axis]")];
  const everyFrame = () => {
    if (!scene) return;
    const a = scene.axes();
    const drawn = AXES.map(({ k, sign }, i) => ({ el: marks[i], x: a[k][0] * sign * 33, y: a[k][1] * sign * 33, z: a[k][2] * sign })).sort((p, q) => p.z - q.z);
    drawn.forEach(({ el, x, y, z }) => {
      for (const c of el.querySelectorAll("circle, text")) c.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
      const l = el.querySelector("line");
      l?.setAttribute("x2", x.toFixed(2));
      l?.setAttribute("y2", y.toFixed(2));
      el.style.opacity = String(0.62 + 0.38 * ((z + 1) / 2));
    });
    // nearest last, so it is on top; reorder only when it changed, or a press on one would be lost
    if (drawn.some(({ el }, i) => axes.children[i + 1] !== el) && !axes.contains(document.activeElement)) drawn.forEach(({ el }) => axes.appendChild(el));
    if (!on.sizes) return;
    scene.edgesOfBox().forEach(([p, q, mid], i) => {
      const [line, c1, c2] = lines.slice(i * 3, i * 3 + 3);
      for (const [k, v] of Object.entries({ x1: p[0], y1: p[1], x2: q[0], y2: q[1] })) line.setAttribute(k, v.toFixed(1));
      c1.setAttribute("cx", p[0].toFixed(1)); c1.setAttribute("cy", p[1].toFixed(1));
      c2.setAttribute("cx", q[0].toFixed(1)); c2.setAttribute("cy", q[1].toFixed(1));
      labels[i].style.transform = `translate(${mid[0].toFixed(1)}px, ${mid[1].toFixed(1)}px) translate(-50%, -50%)`;
      labels[i].style.visibility = Math.hypot(p[0] - q[0], p[1] - q[1]) < 18 ? "hidden" : ""; // end on: nothing to measure
    });
  };

  const show = async (i: number) => {
    if (!models[i]) return;
    at = i;
    const m = models[i];
    $(".v3d-title b").textContent = m.name;
    $(".v3d-title span").textContent = m.category;
    if (many) {
      $(".v3d-count").textContent = `${i + 1} of ${models.length}`;
      $<HTMLButtonElement>('[data-v3d="prev"]').disabled = i === 0;
      $<HTMLButtonElement>('[data-v3d="next"]').disabled = i === models.length - 1;
      dialog.querySelectorAll<HTMLElement>("[data-go]").forEach((b) => {
        const here = Number(b.dataset.go) === i, strip = b.parentElement!;
        b.setAttribute("aria-current", String(here));
        if (here) strip.scrollTo({ left: b.offsetLeft - strip.offsetLeft - (strip.clientWidth - b.offsetWidth) / 2, behavior: "smooth" });
      });
    }
    const page = `/products/${encodeURIComponent(m.id)}`;
    const row = (k: string, v: string) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : "");
    $(".v3d-side").innerHTML = `
      <dl>${row("Unit price", esc(m.price))}${row("Capacity", esc(m.capacity))}${row("Width", `${mm(m.size[0])} mm`)}${row("Depth", `${mm(m.size[1])} mm`)}${row("Height", `${mm(m.size[2])} mm`)}${row("Standards", m.standards.map(esc).join("<br>"))}</dl>
      ${m.materials.length ? `<h3>Materials</h3><p class="ptags">${m.materials.map((x) => `<span class="tag">${esc(x)}</span>`).join("")}</p>` : ""}
      ${location.pathname === page ? "" : `<a class="btn" href="${page}">Open product</a>`}
      <p class="v3d-help">Drag to turn, scroll to zoom, right-drag to move. Keys as in Blender: 1 front, 3 side, 7 top, 5 flat, Z shading.</p>`;
    labels.forEach((l, k) => (l.textContent = `${mm(m.size[k])} mm`));
    $(".v3d-info span").textContent = "Loading";
    // the picture stands in until the model is there
    canvas.querySelectorAll("img, p").forEach((x) => x.remove());
    canvas.insertAdjacentHTML("beforeend", `<img src="${esc(m.image)}" alt="">`);
    canvas.classList.add("wait");
    try {
      const { Scene3d } = await engine();
      if (!dialog.open || at !== i) return;
      if (!scene) {
        scene = new Scene3d(canvas, { dark: dark(), grid: true });
        scene.onFrame = everyFrame;
        scene.onTouch = () => {
          on.rotate = false;
          view = "";
          scene?.setTurning(false);
          paint();
        };
      }
      const s = scene;
      if (!(await s.load(m.glb)) || at !== i) return;
      view = on.rotate ? "" : "Angle";
      apply();
      $(".v3d-info span").textContent = `${mm(Math.round(s.triangles))} triangles`;
      canvas.querySelector("img")?.remove();
      canvas.classList.remove("wait");
      roomView($(".v3d-body"), m, $<HTMLElement>(".v3d-ar"));
    } catch {
      if (at !== i) return;
      canvas.querySelector("img")?.remove();
      canvas.insertAdjacentHTML("beforeend", "<p>The 3D view could not load. Check the connection and try again.</p>");
      $(".v3d-info span").textContent = "";
    }
  };

  const flip = (k: keyof typeof on) => () => {
    on[k] = !on[k];
    if (k === "rotate" && on.rotate) view = "";
    apply();
  };
  const act: Record<string, () => void> = {
    close: () => dialog.close(), prev: () => void show(at - 1), next: () => void show(at + 1),
    fullscreen: () => void (document.fullscreenElement ? document.exitFullscreen() : dialog.requestFullscreen?.())?.catch(() => {}),
    panel: () => dialog.classList.toggle("no-side"), home: () => look("Angle"),
    rotate: flip("rotate"), sizes: flip("sizes"), grid: flip("grid"), flat: flip("flat"), in: () => scene?.zoom(1.25), out: () => scene?.zoom(0.8),
    shade: () => {
      shade = SHADES[(SHADES.findIndex(([s]) => s === shade) + 1) % 3][0];
      apply();
    },
  };
  dialog.addEventListener("click", (e) => {
    const el = e.target as HTMLElement;
    if (el === dialog) return dialog.close(); // the backdrop
    const d = el.closest<HTMLElement>("[data-go], [data-view], [data-look], [data-shade], [data-v3d]")?.dataset;
    if (!d) return;
    if (d.go) return void show(Number(d.go));
    if (d.view || d.look) return look((d.view ?? d.look) as View);
    if (d.shade) {
      shade = d.shade as Shading;
      return apply();
    }
    act[d.v3d!]?.();
  });
  dialog.addEventListener("keydown", (e) => {
    if (typing(e.target) || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase(), el = e.target as HTMLElement;
    const named = ({ "[": "prev", "]": "next", f: "fullscreen", s: "sizes", g: "grid", n: "panel", z: "shade", "5": "flat", "+": "in", "=": "in", "-": "out" } as Record<string, string>)[key];
    if (KEYS[key]) look(KEYS[key][e.ctrlKey ? 1 : 0]);
    else if (e.ctrlKey) return;
    else if (named) act[named]();
    else if ((key === "enter" || key === " ") && el.closest("[data-look]")) look(el.closest<HTMLElement>("[data-look]")!.dataset.look as View);
    else if (key === " " && !el.closest("button, a")) act.rotate();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  dialog.addEventListener("close", () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    scene?.dispose();
    document.documentElement.classList.remove("v3d-open");
    dialog.remove();
  });
  document.body.appendChild(dialog);
  document.documentElement.classList.add("v3d-open");
  dialog.showModal();
  $<HTMLElement>(".v3d-stage").focus({ preventScroll: true }); // so the keys work at once
  paint();
  void show(at);
}

export function enable3d(): () => void {
  const ac = new AbortController();
  const live: Scene3d[] = [];
  const read = (stage: HTMLElement) => JSON.parse(stage.dataset.model!) as Model3d;
  document.addEventListener("click", async (e) => {
    const stage = (e.target as HTMLElement).closest<HTMLElement>(".stage[data-model]");
    if (!stage) return;
    if ((e.target as HTMLElement).closest(".full3d")) {
      const all = document.querySelector("script[data-models]")?.textContent;
      const here = [...document.querySelectorAll<HTMLElement>(".stage[data-model]")].filter((s) => s.offsetParent).map(read);
      const models = all ? (JSON.parse(all) as Model3d[]) : here.filter((m, i) => here.findIndex((x) => x.id === m.id) === i);
      return openFull(models, Math.max(0, models.findIndex((m) => m.id === read(stage).id)));
    }
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".view3d");
    if (!btn) return;
    btn.disabled = true;
    btn.lastChild!.textContent = "Loading";
    try {
      const { Scene3d } = await engine();
      const s = new Scene3d(stage, { dark: dark(), wheel: false }); // the wheel still scrolls the page
      live.push(s);
      if (!(await s.load(read(stage).glb))) return;
      stage.querySelector(".poster")?.remove();
      stage.classList.add("is-3d");
      btn.remove();
    } catch {
      btn.lastChild!.textContent = "3D unavailable";
    }
  }, { signal: ac.signal });
  return () => {
    ac.abort();
    live.forEach((s) => s.dispose());
    document.querySelector<HTMLDialogElement>("dialog.viewer3d")?.close(); // leaving the page closes the full view
  };
}
