/**
 * The company editor in the browser. Every field names its place in the record (data-k="plant.workforce"),
 * tables of records are rows of data-f fields, and the whole record is saved as JSON. Save stays off until
 * something changes, and leaving with unsaved changes asks first.
 */
import { toast } from "./toast";

type Rec = Record<string, unknown>;

function setPath(obj: Rec, path: string, value: unknown) {
  const keys = path.split(".");
  let o = obj;
  for (const k of keys.slice(0, -1)) {
    if (typeof o[k] !== "object" || o[k] === null) o[k] = {};
    o = o[k] as Rec;
  }
  o[keys.at(-1)!] = value;
}

function readField(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): unknown {
  const type = el.dataset.type;
  if (type === "bool") return (el as HTMLInputElement).checked;
  if (type === "number") return el.value.trim() === "" ? 0 : Number(el.value.replace(/,/g, ""));
  if (type === "list") return el.value.split(",").map((x) => x.trim()).filter(Boolean);
  if (type === "lines") return el.value.split("\n").map((x) => x.trim()).filter(Boolean);
  return el.value.trim();
}

// typed loosely: the Worker types in this project redefine Element, which clashes with the DOM's ParentNode
const fields = (root: { querySelectorAll(sel: string): unknown }, sel: string) => Array.from(root.querySelectorAll(sel) as ArrayLike<unknown>) as unknown as (HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)[];

export function initCompanyForm() {
  const form = document.querySelector("form[data-company]") as HTMLFormElement | null;
  if (!form) return;
  const base = JSON.parse(form.dataset.base!) as Rec;
  const save = form.querySelector("[data-save]") as HTMLButtonElement;
  const cancel = form.querySelector("[data-cancel]") as HTMLButtonElement;
  const msg = form.querySelector("[data-dirty-msg]") as HTMLElement;
  const avg = form.querySelector("[data-avg] b") as HTMLElement | null;

  const collect = (): Rec => {
    const rec = structuredClone(base);
    for (const el of fields(form, "[data-k]")) setPath(rec, el.dataset.k!, readField(el));
    rec.segments = fields(form, "[data-seg]").filter((el) => (el as HTMLInputElement).checked).map((el) => el.value);
    for (const table of Array.from(form.querySelectorAll("[data-rows]")) as HTMLElement[]) {
      const rows = (Array.from(table.querySelectorAll("tbody tr")) as HTMLElement[])
        .map((tr) => Object.fromEntries(fields(tr, "[data-f]").map((el) => [el.dataset.f!, readField(el)])))
        .filter((row) => Object.values(row).some((v) => v !== "" && v !== 0));
      rec[table.dataset.rows!] = rows;
    }
    return rec;
  };

  const inr = (n: number) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : `₹${(n / 1e5).toFixed(1)} L`);
  const showAvg = () => {
    if (!avg) return;
    const fin = (collect().financials as { turnover_inr: number }[]).slice(-3);
    avg.textContent = fin.length ? inr(fin.reduce((s, f) => s + (f.turnover_inr || 0), 0) / fin.length) : "–";
  };

  let initial = JSON.stringify(collect());
  let dirty = false;
  const sync = () => {
    dirty = JSON.stringify(collect()) !== initial;
    save.disabled = !dirty;
    cancel.hidden = !dirty;
    msg.textContent = dirty ? "Unsaved changes" : "All changes saved";
    form.toggleAttribute("data-dirty", dirty);
  };
  form.addEventListener("input", () => {
    showAvg();
    sync();
  });
  form.addEventListener("change", sync);

  form.addEventListener("click", (e) => {
    const el = e.target as HTMLElement;
    const add = el.closest("[data-add]") as HTMLElement | null;
    if (add) {
      const key = add.dataset.add!;
      const tpl = form.querySelector(`template[data-tpl="${key}"]`) as HTMLTemplateElement;
      const tbody = form.querySelector(`[data-rows="${key}"] tbody`) as HTMLElement;
      tbody.appendChild(tpl.content.cloneNode(true));
      (tbody.lastElementChild?.querySelector("input") as HTMLInputElement | null)?.focus();
      sync();
      return;
    }
    const del = el.closest("[data-del]");
    if (del) {
      del.closest("tr")?.remove();
      showAvg();
      sync();
    }
  });

  cancel.addEventListener("click", () => location.reload());

  form.addEventListener(
    "submit",
    async (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      save.setAttribute("aria-busy", "true");
      save.disabled = true;
      try {
        const r = await fetch("/api/company", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(collect()) });
        const d = (await r.json()) as { ok?: boolean; error?: string; avg_turnover_inr?: number; bis?: number };
        if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
        initial = JSON.stringify(collect());
        sync();
        toast("Company saved", { text: `Average turnover ${inr(d.avg_turnover_inr ?? 0)}, ${d.bis ?? 0} BIS licences. The next run and every answer use it.` });
      } catch (x) {
        toast("Could not save", { text: (x as Error).message, tone: "bad" });
        sync();
      } finally {
        save.removeAttribute("aria-busy");
      }
    },
    true,
  );

  const onUnload = (e: BeforeUnloadEvent) => {
    if (dirty) e.preventDefault();
  };
  window.addEventListener("beforeunload", onUnload);
  const onLeave = (e: Event) => {
    if (dirty && !window.confirm("Leave without saving the company changes?")) e.preventDefault();
  };
  document.addEventListener("astro:before-preparation", onLeave);
  document.addEventListener(
    "astro:after-swap",
    () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("astro:before-preparation", onLeave);
    },
    { once: true },
  );

  // section list follows the scroll
  const links = new Map((Array.from(document.querySelectorAll("[data-setnav]")) as HTMLAnchorElement[]).map((a) => [a.dataset.setnav!, a]));
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) if (en.isIntersecting) links.forEach((a, id) => a.toggleAttribute("aria-current", id === en.target.id));
    },
    { rootMargin: "-20% 0px -70% 0px" },
  );
  document.querySelectorAll("section.sset").forEach((s) => io.observe(s));

  // upload drop zone: names the chosen files and lights up while dragging
  const drop = document.querySelector("[data-drop]") as HTMLElement | null;
  const input = document.querySelector("#docfiles") as HTMLInputElement | null;
  const picked = document.querySelector("[data-picked]") as HTMLElement | null;
  if (drop && input && picked) {
    const show = () => (picked.textContent = input.files?.length ? Array.from(input.files).map((f) => f.name).join(", ") : "");
    input.addEventListener("change", show);
    drop.addEventListener("dragover", (e) => {
      e.preventDefault();
      drop.classList.add("over");
    });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      if (e.dataTransfer?.files.length) {
        input.files = e.dataTransfer.files;
        show();
      }
    });
  }
}
