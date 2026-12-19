/**
 * Where tender files live: an R2 bucket (binding FILES) when the account has R2, otherwise Workers KV
 * (binding FILES_KV, up to 25 MB per value). Same keys either way, so switching is a config change.
 */

export interface StoredFile {
  body: ReadableStream;
  contentType: string;
  etag: string;
}

export interface FileStore {
  readonly kind: "r2" | "kv";
  readonly maxBytes: number;
  put(key: string, data: Uint8Array | string, contentType: string): Promise<void>;
  bytes(key: string): Promise<Uint8Array | null>;
  json<T>(key: string): Promise<T | null>;
  stream(key: string): Promise<StoredFile | null>;
  delete(key: string): Promise<void>;
}

class R2Files implements FileStore {
  readonly kind = "r2";
  readonly maxBytes = 40 * 1024 * 1024;
  constructor(private bucket: R2Bucket) {}
  async put(key: string, data: Uint8Array | string, contentType: string) {
    await this.bucket.put(key, data, { httpMetadata: { contentType } });
  }
  async bytes(key: string) {
    const o = await this.bucket.get(key);
    return o ? new Uint8Array(await o.arrayBuffer()) : null;
  }
  async json<T>(key: string) {
    const o = await this.bucket.get(key);
    return o ? ((await o.json()) as T) : null;
  }
  async stream(key: string) {
    const o = await this.bucket.get(key);
    return o ? { body: o.body, contentType: o.httpMetadata?.contentType ?? "application/octet-stream", etag: o.httpEtag } : null;
  }
  async delete(key: string) {
    await this.bucket.delete(key);
  }
}

class KvFiles implements FileStore {
  readonly kind = "kv";
  readonly maxBytes = 24 * 1024 * 1024;
  constructor(private kv: KVNamespace) {}
  async put(key: string, data: Uint8Array | string, contentType: string) {
    await this.kv.put(key, data, { metadata: { contentType } });
  }
  async bytes(key: string) {
    const v = await this.kv.get(key, "arrayBuffer");
    return v ? new Uint8Array(v) : null;
  }
  async json<T>(key: string) {
    return (await this.kv.get(key, "json")) as T | null;
  }
  async stream(key: string) {
    const r = await this.kv.getWithMetadata<{ contentType?: string }>(key, "stream");
    return r.value ? { body: r.value, contentType: r.metadata?.contentType ?? "application/octet-stream", etag: `"${key.length}-${key.slice(-12)}"` } : null;
  }
  async delete(key: string) {
    await this.kv.delete(key);
  }
}

export function files(env: Env): FileStore {
  const e = env as unknown as { FILES?: R2Bucket; FILES_KV?: KVNamespace };
  if (e.FILES) return new R2Files(e.FILES);
  if (e.FILES_KV) return new KvFiles(e.FILES_KV);
  throw new Error("No file storage configured: bind an R2 bucket as FILES or a KV namespace as FILES_KV");
}
