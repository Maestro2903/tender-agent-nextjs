"use client";
import { useState } from "react";
import { fileSize } from "@/lib/format";
import { Icon } from "./Icon";

/** A file box you can drop onto. The native input covers the whole box, so dropping needs no code of ours. */
export function FileDrop({ id, name, accept, hint }: { id: string; name: string; accept: string; hint: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  return (
    <div className={`filedrop${over ? " over" : ""}`} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
      <Icon name="upload" size={18} />
      <b>{files.length ? `${files.length} file${files.length === 1 ? "" : "s"} chosen` : "Drop the PDFs here, or choose them"}</b>
      <span>{files.length ? files.map((f) => `${f.name} (${fileSize(f.size)})`).join(", ") : hint}</span>
      <input id={id} name={name} type="file" accept={accept} multiple required aria-label="Tender PDFs" onChange={(e) => setFiles([...(e.target.files ?? [])])} />
    </div>
  );
}
