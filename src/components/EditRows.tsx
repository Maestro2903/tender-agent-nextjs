"use client";
import { useState } from "react";
import { Icon } from "./Icon";

export interface Column {
  f: string;
  head: string;
  placeholder?: string;
  type?: "number" | "date";
  className?: string;
  options?: string[];
  blank?: string; // what a new row starts with
}

/** A table of records people add rows to; src/lib/company-form.ts reads the rows when the form is saved. */
export function EditRows({ name, columns, rows, add, remove, wide }: { name: string; columns: Column[]; rows: object[]; add: string; remove: string; wide?: boolean }) {
  const [list, setList] = useState(() => rows.map((row, id) => ({ id, row: row as Record<string, string | number>, fresh: false })));
  const table = (
    <table className={`ctable edit${wide ? " wide" : ""}`} data-rows={name}>
      <thead>
        <tr>
          {columns.map((c) => <th key={c.f} className={c.type === "number" ? "num" : undefined}>{c.head}</th>)}
          <th aria-label="Remove" />
        </tr>
      </thead>
      <tbody>
        {list.map(({ id, row, fresh }) => (
          <tr key={id}>
            {columns.map((c, i) => {
              const value = row[c.f] ?? c.blank ?? "";
              return (
                <td key={c.f}>
                  {c.options ? (
                    <select data-f={c.f} aria-label={c.head} defaultValue={value || c.options[0]}>
                      {c.options.map((o) => <option key={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input
                      data-f={c.f}
                      data-type={c.type === "number" ? "number" : undefined}
                      type={c.type === "date" ? "date" : undefined}
                      inputMode={c.type === "number" ? "numeric" : undefined}
                      className={c.className ?? (c.type === "number" ? "num" : undefined)}
                      placeholder={c.placeholder}
                      aria-label={c.head}
                      defaultValue={value}
                      autoFocus={fresh && i === 0}
                    />
                  )}
                </td>
              );
            })}
            <td>
              <button type="button" className="iconbtn" aria-label={remove} onClick={() => setList((l) => l.filter((x) => x.id !== id))}><Icon name="x" size={14} /></button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <>
      {wide ? <div className="ct-wrap edit-scroll">{table}</div> : table}
      <button type="button" className="btn sm ghost addrow" onClick={() => setList((l) => [...l, { id: Math.max(-1, ...l.map((x) => x.id)) + 1, row: {}, fresh: true }])}>
        <Icon name="plus" size={14} />{add}
      </button>
    </>
  );
}
