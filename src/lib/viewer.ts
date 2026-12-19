/**
 * 3D product models. The photo shows first, so pages stay light; Google's <model-viewer> (one pinned CDN
 * version) loads only when someone asks.
 *   "View in 3D"  swaps the photo for a model you can turn, in place.
 *   "Full view"   opens the model full screen: drag to turn, scroll or pinch to zoom, preset views,
 *                 auto-rotate, the product's size and specs alongside, and AR on phones that support it.
 */
const SRC = "https://cdn.jsdelivr.net/npm/@google/model-viewer@4.4.0/dist/model-viewer.min.js";
let loading: Promise<void> | null = null;

function load(): Promise<void> {
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.type = "module";
    s.src = SRC;
    s.onload = () => customElements.whenDefined("model-viewer").then(() => resolve());
    s.onerror = () => {
      loading = null;
      reject(new Error("model-viewer failed to load"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

interface ModelViewerEl extends HTMLElement {
  cameraOrbit: string;
  fieldOfView: string;
  autoRotate: boolean;
  jumpCameraToGoal(): void;
  resetTurntableRotation(): void;
  canActivateAR?: boolean;
  activateAR?(): void;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function modelViewer(stage: HTMLElement, full: boolean): ModelViewerEl {
  const mv = document.createElement("model-viewer") as ModelViewerEl;
  mv.setAttribute("src", stage.dataset.glb!);
  mv.setAttribute("alt", `3D model of ${stage.dataset.name ?? "the product"}`);
  mv.setAttribute("camera-controls", "");
  // Light, matte furniture on a dark studio backdrop. The "legacy" environment has a clear key light, so
  // each face of a white cabinet gets its own shade; exposure stays under 1 so the lit faces don't clip to
  // flat white; a firm contact shadow grounds it. The thumbnails are rendered with the same settings.
  mv.setAttribute("shadow-intensity", "1.3");
  mv.setAttribute("shadow-softness", "0.5");
  mv.setAttribute("exposure", "0.82");
  mv.setAttribute("tone-mapping", "neutral");
  mv.setAttribute("environment-image", "legacy");
  mv.setAttribute("interaction-prompt", full ? "auto" : "none");
  mv.setAttribute("touch-action", full ? "none" : "pan-y");
  mv.setAttribute("camera-orbit", "-35deg 70deg auto");
  // Leave a margin round the model: model-viewer frames it edge to edge, so step back from its own radius.
  mv.addEventListener(
    "load",
    () => {
      const r = (mv as unknown as { getCameraOrbit(): { radius: number } }).getCameraOrbit().radius;
      mv.dataset.radius = String(r * (full ? 1.3 : 1.12));
      // The default zoom-out limit is the framing radius itself; allow stepping back past it.
      mv.setAttribute("max-camera-orbit", `auto ${full ? "180deg" : "auto"} ${r * 3}m`);
      mv.cameraOrbit = `-35deg 70deg ${mv.dataset.radius}m`;
      mv.jumpCameraToGoal();
    },
    { once: true },
  );
  if (full) {
    mv.setAttribute("auto-rotate", "");
    mv.setAttribute("auto-rotate-delay", "600");
    mv.setAttribute("rotation-per-second", "18deg");
    mv.setAttribute("min-camera-orbit", "auto 0deg auto");
    mv.setAttribute("ar", "");
    mv.setAttribute("ar-modes", "webxr scene-viewer quick-look");
  }
  return mv;
}

const VIEWS: Record<string, string> = {
  angle: "-35deg 70deg",
  front: "0deg 85deg",
  side: "90deg 85deg",
  top: "0deg 8deg",
};

function openFull(stage: HTMLElement) {
  const d = stage.dataset;
  const facts = [
    d.dims ? ["Size", `${d.dims} mm (W × D × H)`] : null,
    d.materials ? ["Materials", d.materials] : null,
    d.price ? ["Unit price", d.price] : null,
    d.capacity ? ["We make", `${d.capacity} a month`] : null,
    d.standards ? ["Standards", d.standards] : null,
  ].filter((x): x is string[] => !!x);

  const dialog = document.createElement("dialog");
  dialog.className = "viewer3d";
  dialog.setAttribute("aria-label", `${d.name ?? "Product"} in 3D`);
  dialog.innerHTML = `
    <div class="v3d-top">
      <div class="v3d-title"><b>${esc(d.name ?? "Product")}</b>${d.category ? `<span>${esc(d.category)}</span>` : ""}</div>
      <div class="v3d-actions">
        <button class="btn sm ghost" type="button" data-v3d="fullscreen" title="Fill the screen (F)">Full screen</button>
        <button class="iconbtn" type="button" data-v3d="close" aria-label="Close (Esc)">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
    </div>
    <div class="v3d-body">
      <div class="v3d-stage">
        <div class="v3d-canvas">
          <div class="v3d-loading"><span class="v3d-spin" aria-hidden="true"></span>Loading the model…</div>
        </div>
        <div class="v3d-bar" role="toolbar" aria-label="Views">
          <div class="v3d-views">
            ${Object.keys(VIEWS).map((v, i) => `<button type="button" data-view="${v}" aria-pressed="${i === 0}" title="${v[0].toUpperCase()}${v.slice(1)} view (${i + 1})">${v[0].toUpperCase()}${v.slice(1)}</button>`).join("")}
          </div>
          <span class="v3d-sep" aria-hidden="true"></span>
          <button type="button" class="v3d-tool" data-v3d="rotate" aria-pressed="true" title="Turn by itself (Space)">Auto-rotate</button>
          <button type="button" class="v3d-tool" data-v3d="reset" title="Back to the start (R)">Reset</button>
          <button type="button" class="v3d-tool primary" data-v3d="ar" hidden>View in your room</button>
        </div>
      </div>
      <aside class="v3d-side">
        <dl>${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
        <p class="v3d-help">Drag to turn, scroll or pinch to zoom, right-drag to move.</p>
      </aside>
    </div>`;
  document.body.appendChild(dialog);
  dialog.showModal();
  document.documentElement.classList.add("v3d-open");

  let mv: ModelViewerEl | null = null;
  const canvas = dialog.querySelector<HTMLElement>(".v3d-canvas")!;
  const rotateBtn = dialog.querySelector<HTMLButtonElement>('[data-v3d="rotate"]')!;
  const arBtn = dialog.querySelector<HTMLButtonElement>('[data-v3d="ar"]')!;

  const setView = (name: string) => {
    if (!mv) return;
    // A preset view is a still view: stop turning and undo the turn so "Front" really faces front.
    setRotate(false);
    mv.resetTurntableRotation();
    mv.cameraOrbit = `${VIEWS[name]} ${mv.dataset.radius ? `${mv.dataset.radius}m` : "auto"}`;
    mv.fieldOfView = "auto";
    dialog.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === name)));
  };
  const setRotate = (on: boolean) => {
    if (!mv) return;
    mv.autoRotate = on;
    rotateBtn.setAttribute("aria-pressed", String(on));
  };
  const close = () => dialog.close();

  load()
    .then(() => {
      mv = modelViewer(stage, true);
      canvas.replaceChildren(mv);
      mv.addEventListener("load", () => {
        if (mv?.canActivateAR) arBtn.hidden = false;
      });
      mv.addEventListener("error", () => {
        canvas.innerHTML = `<div class="v3d-loading">This model could not be shown.</div>`;
      });
    })
    .catch(() => {
      canvas.innerHTML = `<div class="v3d-loading">The 3D viewer could not load. Check the connection and try again.</div>`;
    });

  dialog.addEventListener("click", (e) => {
    const el = e.target as HTMLElement;
    if (el === dialog) return close(); // the backdrop
    const view = el.closest<HTMLElement>("[data-view]")?.dataset.view;
    if (view) return setView(view);
    switch (el.closest<HTMLElement>("[data-v3d]")?.dataset.v3d) {
      case "close":
        return close();
      case "rotate":
        return setRotate(!mv?.autoRotate);
      case "reset":
        setView("angle");
        return setRotate(true);
      case "fullscreen":
        if (document.fullscreenElement) document.exitFullscreen();
        else dialog.requestFullscreen?.().catch(() => {});
        return;
      case "ar":
        return mv?.activateAR?.();
    }
  });
  dialog.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement).closest("input, textarea, select")) return;
    if (e.key === "r" || e.key === "R") {
      setView("angle");
      setRotate(true);
    } else if (e.key === " ") {
      e.preventDefault();
      setRotate(!mv?.autoRotate);
    } else if (e.key === "f" || e.key === "F") {
      if (document.fullscreenElement) document.exitFullscreen();
      else dialog.requestFullscreen?.().catch(() => {});
    } else if (["1", "2", "3", "4"].includes(e.key)) {
      setView(Object.keys(VIEWS)[Number(e.key) - 1]);
    }
  });
  dialog.addEventListener("close", () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    document.documentElement.classList.remove("v3d-open");
    dialog.remove();
  });
  // A page swap removes the body; make sure the open dialog goes with it cleanly.
  document.addEventListener("astro:before-swap", close, { once: true });
}

let enabled = false;

export function enable3d() {
  if (enabled) return; // pages share this module; one listener serves them all
  enabled = true;
  document.addEventListener("click", async (e) => {
    const el = e.target as HTMLElement;
    const fullBtn = el.closest<HTMLButtonElement>(".full3d");
    if (fullBtn) {
      const stage = fullBtn.closest<HTMLElement>(".stage");
      if (stage?.dataset.glb) openFull(stage);
      return;
    }
    const btn = el.closest<HTMLButtonElement>(".view3d");
    if (!btn) return;
    const stage = btn.closest<HTMLElement>(".stage");
    if (!stage?.dataset.glb) return;
    btn.textContent = "Loading…";
    btn.disabled = true;
    try {
      await load();
      const full = stage.querySelector(".full3d");
      stage.replaceChildren(modelViewer(stage, false));
      stage.classList.add("is-3d"); // dark studio backdrop behind the model
      if (full) stage.appendChild(full); // keep "Full view" on the turned model
    } catch {
      btn.textContent = "3D unavailable";
    }
  });
}
