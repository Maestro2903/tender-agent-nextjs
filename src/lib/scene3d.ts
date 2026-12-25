/**
 * A product model in a viewport that works like Blender's: a floor grid with a red and a green axis, wire, solid
 * and material shading, flat or perspective, preset views, and a caller-drawn axis ball. three.js, loaded only
 * when a model is opened. Models are in metres, Y up, standing on the floor (see scripts/models).
 */
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export type Shading = "wire" | "solid" | "material";
/** Where the camera stands, as seen from the model. */
export const VIEWS = {
  Angle: [-0.54, 0.34, 0.77], Front: [0, 0, 1], Back: [0, 0, -1], Right: [1, 0, 0], Left: [-1, 0, 0], Top: [0, 1, 0], Bottom: [0, -1, 0],
} as const satisfies Record<string, readonly [number, number, number]>;
export type View = keyof typeof VIEWS;

const files = new Map<string, Promise<T.Group>>();
const fetchModel = (url: string) => {
  let p = files.get(url);
  if (!p) {
    p = new GLTFLoader().loadAsync(url).then((g) => g.scene);
    p.catch(() => files.delete(url));
    files.set(url, p);
  }
  return p;
};

export class Scene3d {
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private persp = new T.PerspectiveCamera(26, 1, 0.01, 200);
  private ortho = new T.OrthographicCamera(-1, 1, 1, -1, -100, 200);
  private camera: T.PerspectiveCamera | T.OrthographicCamera = this.persp;
  private controls: OrbitControls;
  private model: T.Group | null = null;
  private edges = new T.Group();
  private grid = new T.Group();
  private sun = new T.DirectionalLight(0xffffff, 1.5);
  private box = new T.Box3();
  private radius = 1;
  private clay = new T.MeshStandardMaterial({ color: 0xb9bcc1, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  private paper = new T.MeshBasicMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  private line = new T.LineBasicMaterial({ color: 0x26282c });
  private move: { from: T.Spherical; to: T.Spherical; t0: number } | null = null;
  private stopped = false;
  private shade: Shading = "material";
  private size = new ResizeObserver(() => this.fitCanvas());
  /** Runs after every frame, for what the page draws over the model. */
  onFrame: (() => void) | null = null;
  onTouch: (() => void) | null = null;
  triangles = 0;

  constructor(private host: HTMLElement, opts: { dark: boolean; grid?: boolean; wheel?: boolean }) {
    this.renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.toneMapping = T.NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    const pm = new T.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.75;
    pm.dispose();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 6;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.01;
    const floor = new T.Mesh(new T.PlaneGeometry(60, 60), new T.ShadowMaterial({ opacity: opts.dark ? 0.45 : 0.16 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.001;
    floor.receiveShadow = true;
    this.line.color.set(opts.dark ? 0xd6d8dc : 0x26282c);
    this.paper.color.set(opts.dark ? 0x202124 : 0xf6f7f8);
    this.scene.add(this.sun, this.sun.target, floor, this.grid, this.edges);
    this.grid.visible = !!opts.grid;
    this.drawGrid(opts.dark);
    this.controls = this.steer(this.persp);
    this.controls.enableZoom = opts.wheel !== false;
    this.size.observe(host);
    this.fitCanvas();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Lines every 10 cm, stronger every metre, fading out; X red and depth green, as Blender colours them. */
  private drawGrid(dark: boolean) {
    const ink = dark ? 0xffffff : 0x000000, far = 8;
    const add = (step: number, opacity: number, skip: number) => {
      const p: number[] = [], c: number[] = [], n = Math.round(far / step), col = new T.Color(ink);
      for (let i = -n; i <= n; i++) {
        if (i === 0 || (skip && i % skip === 0)) continue;
        const at = i * step;
        for (let k = -n; k < n; k += Math.max(1, Math.round(0.5 / step))) {
          const a = k * step, b = Math.min(far, a + 0.5);
          for (const [x, z] of [[a, at], [b, at], [at, a], [at, b]]) {
            p.push(x, 0, z);
            c.push(col.r, col.g, col.b, opacity * Math.max(0, 1 - Math.hypot(x, z) / far) ** 1.6);
          }
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
      g.setAttribute("color", new T.Float32BufferAttribute(c, 4));
      this.grid.add(new T.LineSegments(g, new T.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })));
    };
    add(0.1, 0.07, 10);
    add(1, 0.22, 0);
    for (const [color, x, z] of [[0xe5484d, far, 0], [0x46a758, 0, far]] as const) {
      const g = new T.BufferGeometry().setFromPoints([new T.Vector3(-x, 0, -z), new T.Vector3(x, 0, z)]);
      this.grid.add(new T.Line(g, new T.LineBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false })));
    }
  }

  private steer(camera: T.Camera) {
    const c = new OrbitControls(camera, this.renderer.domElement);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.autoRotateSpeed = 1.2;
    c.addEventListener("start", () => {
      this.move = null;
      this.onTouch?.();
    });
    return c;
  }

  async load(url: string): Promise<boolean> {
    const src = await fetchModel(url);
    if (this.stopped) return false;
    if (this.model) this.scene.remove(this.model);
    this.edges.clear();
    this.triangles = 0;
    const m = src.clone(true);
    m.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      o.castShadow = o.receiveShadow = true;
      o.userData.own = o.material;
      const g = o.geometry as T.BufferGeometry;
      this.triangles += (g.index?.count ?? g.attributes.position.count) / 3;
    });
    this.model = m;
    this.scene.add(m);
    m.updateMatrixWorld(true);
    this.box.setFromObject(m);
    this.radius = this.box.getSize(new T.Vector3()).length() / 2;
    const c = this.box.getCenter(new T.Vector3()), r = this.radius;
    this.sun.position.set(c.x - r * 1.4, c.y + r * 3.2, c.z + r * 1.8);
    this.sun.target.position.copy(c);
    Object.assign(this.sun.shadow.camera, { left: -r * 1.7, right: r * 1.7, top: r * 1.7, bottom: -r * 1.7, near: 0.01, far: r * 8 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.setShading(this.shade);
    this.look("Angle", false);
    return true;
  }

  /** Distance at which the whole box shows from a direction, whatever the shape of the window. */
  private reach(dir: T.Vector3) {
    const up = Math.abs(dir.y) > 0.98 ? new T.Vector3(0, 0, -1) : new T.Vector3(0, 1, 0);
    const right = new T.Vector3().crossVectors(up, dir).normalize(), top = new T.Vector3().crossVectors(dir, right);
    const h = this.box.getSize(new T.Vector3()).multiplyScalar(0.5);
    const along = (v: T.Vector3) => Math.abs(v.x) * h.x + Math.abs(v.y) * h.y + Math.abs(v.z) * h.z;
    const tan = Math.tan(T.MathUtils.degToRad(this.persp.fov / 2));
    return (Math.max(along(top), along(right) / this.persp.aspect) / tan) * 1.22 + along(dir);
  }

  look(view: View, smooth = true) {
    const dir = new T.Vector3(...VIEWS[view]).normalize(), target = this.box.getCenter(new T.Vector3());
    // straight up or down has no left and right; lean a hair towards the front
    if (Math.abs(dir.y) > 0.99) dir.set(0, dir.y, 0.0001).normalize();
    const to = new T.Spherical().setFromVector3(dir.multiplyScalar(this.reach(dir.clone())));
    this.controls.target.copy(target);
    this.persp.zoom = this.ortho.zoom = 1;
    const from = new T.Spherical().setFromVector3(this.camera.position.clone().sub(target));
    // turn the short way round
    while (to.theta - from.theta > Math.PI) to.theta -= 2 * Math.PI;
    while (to.theta - from.theta < -Math.PI) to.theta += 2 * Math.PI;
    if (smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches) this.move = { from, to, t0: performance.now() };
    else {
      this.move = null;
      this.camera.position.setFromSpherical(to).add(target);
      this.controls.update();
    }
    this.fitCanvas();
  }

  setShading(s: Shading) {
    this.shade = s;
    if (s !== "material" && this.model && !this.edges.children.length) {
      this.model.traverse((o) => {
        if (!(o instanceof T.Mesh)) return;
        const l = new T.LineSegments(new T.EdgesGeometry(o.geometry as T.BufferGeometry, 28), this.line);
        l.applyMatrix4(o.matrixWorld);
        this.edges.add(l);
      });
    }
    this.edges.visible = s !== "material";
    this.line.transparent = true;
    this.line.opacity = s === "solid" ? 0.35 : 0.9;
    this.model?.traverse((o) => {
      if (o instanceof T.Mesh) o.material = s === "material" ? o.userData.own : s === "solid" ? this.clay : this.paper;
    });
  }

  get flat() {
    return this.camera === this.ortho;
  }
  setFlat(on: boolean) {
    if (on === this.flat) return;
    const next = on ? this.ortho : this.persp, { target, autoRotate, enableZoom } = this.controls;
    next.position.copy(this.camera.position);
    this.camera = next;
    this.controls.dispose();
    this.controls = this.steer(next);
    this.controls.target.copy(target);
    Object.assign(this.controls, { autoRotate, enableZoom });
    this.fitCanvas();
    this.controls.update();
  }
  setGrid(on: boolean) {
    this.grid.visible = on;
  }
  setTurning(on: boolean) {
    this.controls.autoRotate = on;
  }
  zoom(by: number) {
    this.move = null;
    if (this.flat) this.ortho.zoom = T.MathUtils.clamp(this.ortho.zoom * by, 0.2, 12);
    else {
      const v = this.camera.position.clone().sub(this.controls.target);
      this.camera.position.copy(this.controls.target).add(v.setLength(T.MathUtils.clamp(v.length() / by, this.radius * 0.3, this.radius * 20)));
    }
    this.ortho.updateProjectionMatrix();
  }

  /** The world axes as they look on screen, for the axis ball: x and y to draw at, z towards the viewer. */
  axes(): Record<"x" | "y" | "z", [number, number, number]> {
    const q = this.camera.quaternion.clone().invert();
    const f = (x: number, y: number, z: number): [number, number, number] => {
      const v = new T.Vector3(x, y, z).applyQuaternion(q);
      return [v.x, -v.y, v.z];
    };
    return { x: f(1, 0, 0), y: f(0, 0, -1), z: f(0, 1, 0) }; // named as Blender names them: Z is up
  }
  /** Ends and middle of the width, depth and height lines, in pixels of the host. */
  edgesOfBox(): [number, number][][] {
    const { min: a, max: b } = this.box, g = this.radius * 0.07;
    const px = (x: number, y: number, z: number): [number, number] => {
      const v = new T.Vector3(x, y, z).project(this.camera);
      return [((v.x + 1) / 2) * this.host.clientWidth, ((1 - v.y) / 2) * this.host.clientHeight];
    };
    const my = (a.y + b.y) / 2;
    return [
      [px(a.x, a.y, b.z + g), px(b.x, a.y, b.z + g), px((a.x + b.x) / 2, a.y, b.z + g)],
      [px(a.x - g, a.y, a.z), px(a.x - g, a.y, b.z), px(a.x - g, a.y, (a.z + b.z) / 2)],
      [px(b.x + g, a.y, b.z), px(b.x + g, b.y, b.z), px(b.x + g, my, b.z)],
    ];
  }

  private fitCanvas() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.persp.aspect = w / h;
    this.persp.updateProjectionMatrix();
    // the flat camera shows as much as the other does at the same distance
    const d = this.camera.position.distanceTo(this.controls?.target ?? new T.Vector3()) || 1;
    const half = d * Math.tan(T.MathUtils.degToRad(this.persp.fov / 2));
    Object.assign(this.ortho, { left: -half * (w / h), right: half * (w / h), top: half, bottom: -half });
    this.ortho.updateProjectionMatrix();
  }
  private frame() {
    if (this.move) {
      const { from, to, t0 } = this.move, t = Math.min(1, (performance.now() - t0) / 380), k = 1 - (1 - t) ** 3;
      const s = new T.Spherical(T.MathUtils.lerp(from.radius, to.radius, k), T.MathUtils.lerp(from.phi, to.phi, k), T.MathUtils.lerp(from.theta, to.theta, k));
      this.camera.position.setFromSpherical(s).add(this.controls.target);
      if (this.flat) this.fitCanvas();
      if (t === 1) this.move = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.onFrame?.();
  }
  dispose() {
    this.stopped = true;
    this.renderer.setAnimationLoop(null);
    this.size.disconnect();
    this.controls.dispose();
    this.edges.children.forEach((l) => (l as T.LineSegments).geometry.dispose());
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
