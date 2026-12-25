/** The Settings form: Save stays off until something changes, and leaving with unsaved changes asks first. */
import { followSections, guardLeaving } from "./leave-guard";

export function initSettingsForm(): () => void {
  const form = document.querySelector<HTMLFormElement>("form[data-settings]");
  if (!form) return () => {};
  const { signal, abort } = ((c) => ({ signal: c.signal, abort: () => c.abort() }))(new AbortController());
  const save = form.querySelector<HTMLButtonElement>("[data-save]")!;
  const cancel = form.querySelector<HTMLButtonElement>("[data-cancel]")!;
  const msg = form.querySelector<HTMLElement>("[data-dirty-msg]")!;
  const snapshot = () => JSON.stringify([...new FormData(form)]);
  const initial = snapshot();
  let dirty = false;
  const sync = () => {
    dirty = snapshot() !== initial;
    save.disabled = !dirty;
    cancel.hidden = !dirty;
    msg.textContent = dirty ? "Unsaved changes" : "All changes saved";
    form.toggleAttribute("data-dirty", dirty);
  };
  form.addEventListener("input", sync, { signal });
  form.addEventListener("change", sync, { signal });
  cancel.addEventListener("click", () => {
    form.reset();
    sync();
  }, { signal });
  form.addEventListener("submit", () => (dirty = false), { signal });
  const stop = [abort, guardLeaving(() => dirty, "Leave without saving your changes?"), followSections()];
  return () => stop.forEach((f) => f());
}
