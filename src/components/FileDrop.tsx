"use client";
import { useRef, useState } from "react";
import { fileSize } from "@/lib/format";
import { Icon } from "./Icon";

/**
 * A box to drop files on. The native input covers the whole box, so dropping needs no code of ours. What was chosen
 * is listed under it, a row each, and choosing again adds to the list.
 */
export function FileDrop({ id, name, accept, hint, max = 8, maxMb = 24, onFiles }: { id: string; name: string; accept: string; hint: string; max?: number; maxMb?: number; onFiles?: (n: number) => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const big = (f: File) => f.size > maxMb * 1024 * 1024;
  const put = (next: File[]) => {
    const list = new DataTransfer(); // the form sends what the input holds, so it has to hold the same list
    next.forEach((f) => list.items.add(f));
    input.current!.files = list.files;
    input.current!.setCustomValidity(next.some(big) ? `A file is larger than ${maxMb} MB` : next.length > max ? `At most ${max} files` : "");
    setFiles(next);
    onFiles?.(next.length);
  };
  return (
    <div className="filebox">
      <div className={`filedrop${files.length ? " slim" : ""}${over ? " over" : ""}`} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
        <Icon name="upload" size={18} />
        <b>{files.length ? "Add more" : <>Drop PDFs here, or <u>choose files</u></>}</b>
        {!files.length && <span>{hint}</span>}
        <input ref={input} id={id} name={name} type="file" accept={accept} multiple required aria-label={files.length ? "Add more PDFs" : "Choose PDFs"} onChange={(e) => {
          const fresh = [...(e.target.files ?? [])].filter((f) => !files.some((o) => o.name === f.name && o.size === f.size));
          put([...files, ...fresh]);
        }} />
      </div>
      {files.length > 0 && (
        <ul className="filelist">{files.map((f, i) => (
          <li key={`${f.name}${f.size}`}>
            <span className="fileglyph">PDF</span>
            <span><b title={f.name}>{f.name}</b><small className={big(f) || i >= max ? "st-bad" : undefined}>{big(f) ? `${fileSize(f.size)}, larger than ${maxMb} MB` : i >= max ? `More than ${max} files` : fileSize(f.size)}</small></span>
            <button type="button" className="iconbtn" aria-label={`Remove ${f.name}`} onClick={() => put(files.filter((o) => o !== f))}><Icon name="x" size={14} /></button>
          </li>
        ))}</ul>
      )}
    </div>
  );
}
