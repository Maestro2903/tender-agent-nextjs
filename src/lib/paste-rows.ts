/** Rows copied from Excel or a CSV, turned into records. Columns are matched by their heading, or by order. */
import type { Field } from "./company-schema";

export interface Pasted {
  rows: Record<string, unknown>[];
  bad: { line: number; why: string }[];
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** One line into cells; quoted cells may hold the separator. */
function cells(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') cur += line[i++];
      else quoted = !quoted;
    } else if (c === sep && !quoted) {
      out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  return [...out, cur.trim()];
}

/** 31/12/2027, 31-12-2027 and 2027-12-31 are the same day; anything else is refused, not guessed. */
export function toIsoDate(s: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : [];
  if (!y) return null;
  const date = new Date(Date.UTC(+y, +m! - 1, +d!));
  return date.getUTCMonth() === +m! - 1 && date.getUTCDate() === +d! ? date.toISOString().slice(0, 10) : null;
}

/** "48.8 L", "1.2 crore" and "4,88,00,000" in rupees. */
export function toRupees(s: string): number | null {
  const m = /^(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)\s*(cr|crores?|l|lakhs?|lacs?)?$/i.exec(s.trim());
  if (!m) return null;
  const unit = m[2]?.toLowerCase() ?? "";
  return Math.round(Number(m[1].replace(/,/g, "")) * (unit.startsWith("cr") ? 1e7 : unit.startsWith("l") ? 1e5 : 1));
}

export function parseRows(text: string, fields: Field[]): Pasted {
  const lines = text.split(/\r?\n/).map((l, i) => ({ l, n: i + 1 })).filter((x) => x.l.trim());
  if (!lines.length) return { rows: [], bad: [] };
  const sep = lines[0].l.includes("\t") ? "\t" : lines[0].l.includes(";") && !lines[0].l.includes(",") ? ";" : ",";
  const head = cells(lines[0].l, sep).map(plain);
  const at = fields.map((f) => head.findIndex((h) => h && (h === plain(f.label) || h === plain(f.k) || (h.length > 3 && (plain(f.label).startsWith(h) || h.startsWith(plain(f.label)))))));
  const named = at.filter((i) => i >= 0).length >= Math.min(2, fields.length);
  const cols = named ? at : fields.map((_, i) => i);
  const rows: Pasted["rows"] = [];
  const bad: Pasted["bad"] = [];
  for (const { l, n } of named ? lines.slice(1) : lines) {
    const c = cells(l, sep);
    const row: Record<string, unknown> = {};
    let why = "";
    for (const [i, f] of fields.entries()) {
      const raw = cols[i] >= 0 ? c[cols[i]] ?? "" : "";
      let v: unknown = raw;
      if (f.type === "rupees" || f.type === "number") v = raw === "" ? 0 : f.type === "rupees" ? toRupees(raw) : Number(raw.replace(/,/g, ""));
      else if (f.type === "date") v = raw === "" ? "" : toIsoDate(raw);
      else if (f.type === "select") {
        const o = (f.options ?? []).map((x) => (typeof x === "string" ? { value: x, label: x } : x)).find((x) => [plain(x.value), plain(x.label)].includes(plain(raw)));
        v = raw === "" ? "" : o?.value ?? null;
      }
      if (v === null || Number.isNaN(v)) why ||= `${f.label} “${raw}” is not valid`;
      else if (f.required && (v === "" || v === 0)) why ||= `${f.label} is missing`;
      else if (typeof v === "string" && f.check?.(v)) why ||= f.check(v);
      row[f.k] = v;
    }
    if (why) bad.push({ line: n, why });
    else rows.push(row);
  }
  return { rows, bad };
}
