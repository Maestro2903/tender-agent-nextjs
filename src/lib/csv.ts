/** Saves rows as a CSV file that Excel opens. A cell must not run as a formula there. */
export function saveCsv(name: string, head: string[], rows: (string | number | null | undefined)[][]): void {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const guard = (v: string | number | null | undefined) => (typeof v === "number" ? String(v) : cell(/^[=+\-@\t\r]/.test(v ?? "") ? `'${v}` : v ?? ""));
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([`\ufeff${[head, ...rows].map((r) => r.map(guard).join(",")).join("\r\n")}`], { type: "text/csv" })), download: `${name}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
