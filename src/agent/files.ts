/** Tender PDFs, their read text and company documents, kept in the Postgres table `files`. */
import { getDb } from "./db";
import { nowIso } from "./time";

export interface StoredFile {
  body: Uint8Array;
  contentType: string;
  etag: string;
}

export interface FileStore {
  readonly maxBytes: number;
  put(key: string, data: Uint8Array | string, contentType: string): Promise<void>;
  bytes(key: string): Promise<Uint8Array | null>;
  json<T>(key: string): Promise<T | null>;
  stream(key: string): Promise<StoredFile | null>;
  delete(key: string): Promise<void>;
}

type Row = { content_type: string; bytes: Buffer; updated_at: string };

export function files(env: Env): FileStore {
  const row = async (key: string) => (await getDb(env)).prepare("SELECT content_type, bytes, updated_at FROM files WHERE key = ?1").bind(key).first<Row>();
  return {
    maxBytes: 24 * 1024 * 1024,
    async put(key, data, contentType) {
      const buf = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      await (await getDb(env))
        .prepare("INSERT INTO files (key, content_type, bytes, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(key) DO UPDATE SET content_type = ?2, bytes = ?3, updated_at = ?4")
        .bind(key, contentType, buf, nowIso())
        .run();
    },
    async bytes(key) {
      const r = await row(key);
      return r ? new Uint8Array(r.bytes) : null;
    },
    async json<T>(key: string) {
      const r = await row(key);
      return r ? (JSON.parse(r.bytes.toString("utf8")) as T) : null;
    },
    async stream(key) {
      const r = await row(key);
      return r ? { body: new Uint8Array(r.bytes), contentType: r.content_type, etag: `"${r.bytes.length}-${Date.parse(r.updated_at) || 0}"` } : null;
    },
    async delete(key) {
      await (await getDb(env)).prepare("DELETE FROM files WHERE key = ?1").bind(key).run();
    },
  };
}
