/** Asks before something that cannot be undone. Resolves true only when the action button is pressed. */
export function confirmDialog({ title, text, action, danger = false }: { title: string; text?: string; action: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "confirm";
    d.setAttribute("role", "alertdialog");
    d.setAttribute("aria-labelledby", "confirm-title");
    if (text) d.setAttribute("aria-describedby", "confirm-text");
    const h = document.createElement("h2");
    h.id = "confirm-title";
    h.textContent = title;
    const p = document.createElement("p");
    p.id = "confirm-text";
    p.textContent = text ?? "";
    const row = document.createElement("div");
    const make = (label: string, cls: string, value: string) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls;
      b.textContent = label;
      b.addEventListener("click", () => d.close(value));
      return b;
    };
    row.append(make(action === "Leave" ? "Keep editing" : "Cancel", "btn", ""), make(action, `btn ${danger ? "destroy" : "primary"}`, "yes"));
    d.append(h, ...(text ? [p] : []), row);
    d.addEventListener("click", (e) => e.target === d && d.close(""));
    d.addEventListener("close", () => {
      d.remove();
      resolve(d.returnValue === "yes");
    });
    document.body.append(d);
    d.showModal();
  });
}
