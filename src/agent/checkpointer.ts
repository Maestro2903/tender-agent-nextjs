/**
 * LangGraph checkpointer on Postgres. The graph saves its state after every step, keyed by
 * thread id (= run id), so a run that is interrupted (deploy, sleep, crash) resumes from the last
 * finished step instead of starting over. Same contract as LangGraph's SqliteSaver.
 */
import type { RunnableConfig } from "@langchain/core/runnables";
import {
  BaseCheckpointSaver,
  compareWritesSortKeys,
  copyCheckpoint,
  getCheckpointId,
  WRITES_IDX_MAP,
  writesSortKey,
  type ChannelVersions,
  type Checkpoint,
  type CheckpointListOptions,
  type CheckpointMetadata,
  type CheckpointPendingWrite,
  type CheckpointTuple,
  type PendingWrite,
} from "@langchain/langgraph-checkpoint";

import type { Database } from "./pg";

const dec = new TextDecoder();

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

interface CheckpointRow {
  thread_id: string;
  checkpoint_ns: string;
  checkpoint_id: string;
  parent_checkpoint_id: string | null;
  type: string | null;
  checkpoint: string;
  metadata: string;
}

interface WriteRow {
  task_id: string;
  idx: number;
  channel: string;
  type: string | null;
  value: string | null;
  task_path: string;
}

export class PgSaver extends BaseCheckpointSaver {
  constructor(private db: Database) {
    super();
  }

  private async dump(value: unknown): Promise<[string, string]> {
    const [type, bytes] = await this.serde.dumpsTyped(value);
    return [type, type === "json" ? dec.decode(bytes) : `b64:${toB64(bytes)}`];
  }

  private async load(type: string | null, value: string | null): Promise<unknown> {
    if (value === null) return undefined;
    const t = type ?? "json";
    return this.serde.loadsTyped(t, value.startsWith("b64:") ? fromB64(value.slice(4)) : value);
  }

  private async writesFor(threadId: string, ns: string, checkpointId: string): Promise<CheckpointPendingWrite[]> {
    const r = await this.db
      .prepare("SELECT task_id, idx, channel, type, value, task_path FROM checkpoint_writes WHERE thread_id = ?1 AND checkpoint_ns = ?2 AND checkpoint_id = ?3")
      .bind(threadId, ns, checkpointId)
      .all<WriteRow>();
    const rows = [...r.results].sort((a, b) => compareWritesSortKeys(writesSortKey(a.task_path, a.task_id, a.idx), writesSortKey(b.task_path, b.task_id, b.idx)));
    return Promise.all(rows.map(async (w) => [w.task_id, w.channel, await this.load(w.type, w.value)] as CheckpointPendingWrite));
  }

  private async toTuple(row: CheckpointRow): Promise<CheckpointTuple> {
    const checkpoint = (await this.load(row.type, row.checkpoint)) as Checkpoint;
    const metadata = (await this.load(row.type, row.metadata)) as CheckpointMetadata;
    const tuple: CheckpointTuple = {
      config: { configurable: { thread_id: row.thread_id, checkpoint_ns: row.checkpoint_ns, checkpoint_id: row.checkpoint_id } },
      checkpoint,
      metadata,
      pendingWrites: await this.writesFor(row.thread_id, row.checkpoint_ns, row.checkpoint_id),
    };
    if (row.parent_checkpoint_id) {
      tuple.parentConfig = { configurable: { thread_id: row.thread_id, checkpoint_ns: row.checkpoint_ns, checkpoint_id: row.parent_checkpoint_id } };
    }
    return tuple;
  }

  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const threadId = config.configurable?.thread_id as string | undefined;
    if (!threadId) return undefined;
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? "";
    const id = getCheckpointId(config);
    const row = id
      ? await this.db.prepare("SELECT * FROM checkpoints WHERE thread_id = ?1 AND checkpoint_ns = ?2 AND checkpoint_id = ?3").bind(threadId, ns, id).first<CheckpointRow>()
      : await this.db.prepare("SELECT * FROM checkpoints WHERE thread_id = ?1 AND checkpoint_ns = ?2 ORDER BY checkpoint_id DESC LIMIT 1").bind(threadId, ns).first<CheckpointRow>();
    return row ? this.toTuple(row) : undefined;
  }

  async *list(config: RunnableConfig, options?: CheckpointListOptions): AsyncGenerator<CheckpointTuple> {
    const where: string[] = [];
    const args: unknown[] = [];
    const threadId = config.configurable?.thread_id as string | undefined;
    if (threadId) {
      args.push(threadId);
      where.push(`thread_id = ?${args.length}`);
    }
    const ns = config.configurable?.checkpoint_ns as string | undefined;
    if (ns !== undefined) {
      args.push(ns);
      where.push(`checkpoint_ns = ?${args.length}`);
    }
    const before = options?.before?.configurable?.checkpoint_id as string | undefined;
    if (before) {
      args.push(before);
      where.push(`checkpoint_id < ?${args.length}`);
    }
    const limit = options?.limit ? ` LIMIT ${Math.max(0, Math.floor(options.limit))}` : "";
    const sql = `SELECT * FROM checkpoints${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY checkpoint_id DESC${limit}`;
    const r = await this.db.prepare(sql).bind(...args).all<CheckpointRow>();
    for (const row of r.results) {
      const tuple = await this.toTuple(row);
      if (options?.filter && !Object.entries(options.filter).every(([k, v]) => (tuple.metadata as Record<string, unknown>)?.[k] === v)) continue;
      yield tuple;
    }
  }

  async put(config: RunnableConfig, checkpoint: Checkpoint, metadata: CheckpointMetadata, _newVersions: ChannelVersions): Promise<RunnableConfig> {
    const threadId = config.configurable?.thread_id as string | undefined;
    if (!threadId) throw new Error('Cannot save a checkpoint without "thread_id" in config.configurable');
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? "";
    const parent = (config.configurable?.checkpoint_id as string | undefined) ?? null;
    const [type, cp] = await this.dump(copyCheckpoint(checkpoint));
    const [, meta] = await this.dump(metadata);
    await this.db
      .prepare(
        `INSERT INTO checkpoints (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT (thread_id, checkpoint_ns, checkpoint_id) DO UPDATE SET parent_checkpoint_id = ?4, type = ?5, checkpoint = ?6, metadata = ?7`,
      )
      .bind(threadId, ns, checkpoint.id, parent, type, cp, meta)
      .run();
    return { configurable: { thread_id: threadId, checkpoint_ns: ns, checkpoint_id: checkpoint.id } };
  }

  async putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string, taskPath?: string): Promise<void> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? "";
    const checkpointId = config.configurable?.checkpoint_id as string | undefined;
    if (!threadId || !checkpointId) throw new Error("Cannot save writes without thread_id and checkpoint_id");
    const stmts = await Promise.all(
      writes.map(async ([channel, value], i) => {
        const [type, v] = await this.dump(value);
        const idx = WRITES_IDX_MAP[channel] ?? i;
        // Special writes (negative idx) replace; regular writes keep the first value stored.
        const clash = idx < 0 ? "DO UPDATE SET channel = ?6, type = ?7, value = ?8, task_path = ?9" : "DO NOTHING";
        return this.db
          .prepare(`INSERT INTO checkpoint_writes (thread_id, checkpoint_ns, checkpoint_id, task_id, idx, channel, type, value, task_path) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT (thread_id, checkpoint_ns, checkpoint_id, task_id, idx) ${clash}`)
          .bind(threadId, ns, checkpointId, taskId, idx, channel, type, v, taskPath ?? "");
      }),
    );
    if (stmts.length) await this.db.batch(stmts);
  }

  async deleteThread(threadId: string): Promise<void> {
    await this.db.batch([
      this.db.prepare("DELETE FROM checkpoints WHERE thread_id = ?1").bind(threadId),
      this.db.prepare("DELETE FROM checkpoint_writes WHERE thread_id = ?1").bind(threadId),
    ]);
  }

  /** Keep only the newest checkpoint of a finished run (the history is no longer needed to resume). */
  async compact(threadId: string): Promise<void> {
    const latest = await this.db
      .prepare("SELECT checkpoint_id FROM checkpoints WHERE thread_id = ?1 ORDER BY checkpoint_id DESC LIMIT 1")
      .bind(threadId)
      .first<{ checkpoint_id: string }>();
    if (!latest) return;
    await this.db.batch([
      this.db.prepare("DELETE FROM checkpoints WHERE thread_id = ?1 AND checkpoint_id != ?2").bind(threadId, latest.checkpoint_id),
      this.db.prepare("DELETE FROM checkpoint_writes WHERE thread_id = ?1").bind(threadId),
    ]);
  }
}
