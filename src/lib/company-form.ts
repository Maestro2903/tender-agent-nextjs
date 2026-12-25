/**
 * The company editor in the browser. Every field names its place in the record (data-k="plant.workforce"),
 * tables of records are rows of data-f fields, and the whole record is saved as JSON. Save stays off until
 * something changes, and leaving with unsaved changes asks first.
 */
import { followSections, guardLeaving } from "./leave-guard";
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

const fields = (root: ParentNode, sel: string) => Array.from(root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(sel));

export function initCompanyForm(): () => void {
  const form = document.querySelector("form[data-company]") as HTMLFormElement | null;
  if (!form) return () => {};
  const ac = new AbortController();
  const { signal } = ac;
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
  }, { signal });
  form.addEventListener("change", sync, { signal });

  // rows added or removed (EditRows)
  const rows = new MutationObserver(() => {
    showAvg();
    sync();
  });
  form.querySelectorAll("[data-rows] tbody").forEach((t) => rows.observe(t, { childList: true }));

  cancel.addEventListener("click", () => {
    dirty = false;
    location.reload();
  }, { signal });

  form.addEventListener(
    "submit",
    async (e) => {
      e.preventDefault();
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
    { signal },
  );

  // upload drop zone: names the chosen files and lights up while dragging
  const drop = document.querySelector("[data-drop]") as HTMLElement | null;
  const input = document.querySelector("#docfiles") as HTMLInputElement | null;
  const picked = document.querySelector("[data-picked]") as HTMLElement | null;
  if (drop && input && picked) {
    const show = () => (picked.textContent = input.files?.length ? Array.from(input.files).map((f) => f.name).join(", ") : "");
    input.addEventListener("change", show, { signal });
    drop.addEventListener("dragover", (e) => {
      e.preventDefault();
      drop.classList.add("over");
    }, { signal });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"), { signal });
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      if (e.dataTransfer?.files.length) {
        input.files = e.dataTransfer.files;
        show();
      }
    }, { signal });
  }

  const stop = [() => ac.abort(), () => rows.disconnect(), guardLeaving(() => dirty, "Leave without saving the company changes?"), followSections()];
  return () => stop.forEach((f) => f());
}
