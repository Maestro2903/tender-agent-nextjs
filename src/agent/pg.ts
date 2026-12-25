/**
 * Postgres behind the small statement API the agent uses: prepare(sql).bind(...).first() / all() / run(),
 * and batch() for a transaction. Placeholders are numbered (?1, ?2) and become $1, $2.
 */
import pg from "pg";

// COUNT and SUM come back as bigint/numeric strings by default; every number here fits a JS number.
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);

export interface Result<T> {
  results: T[];
  meta: { changes: number };
}

/** ?N -> $N, INSERT OR IGNORE -> ON CONFLICT DO NOTHING. */
export function toPostgres(sql: string): string {
  const out = sql.replace(/\?(\d+)/g, "$$$1");
  return /INSERT OR IGNORE INTO/i.test(out) ? `${out.replace(/INSERT OR IGNORE INTO/i, "INSERT INTO")} ON CONFLICT DO NOTHING` : out;
}

// Postgres text cannot hold a NUL character, which some PDFs carry in their text layer.
const clean = (v: unknown) => (v === undefined ? null : typeof v === "string" ? v.replaceAll("\u0000", "") : v);

type Queryable = Pick<pg.Pool, "query">;

export class Statement {
  constructor(private pool: Queryable, readonly sql: string, readonly args: unknown[] = []) {}

  bind(...args: unknown[]): Statement {
    return new Statement(this.pool, this.sql, args.map(clean));
  }

  async on<T>(q: Queryable): Promise<Result<T>> {
    const r = await q.query(this.sql, this.args);
    return { results: r.rows as T[], meta: { changes: r.rowCount ?? 0 } };
  }

  all<T = Record<string, unknown>>(): Promise<Result<T>> {
    return this.on<T>(this.pool);
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    return (await this.all<T>()).results[0] ?? null;
  }

  run(): Promise<Result<never>> {
    return this.on<never>(this.pool);
  }
}

export class Database {
  readonly pool: pg.Pool;

  constructor(url: string) {
    // Render's internal address needs no TLS; its external one does.
    const external = /\.render\.com/.test(url);
    this.pool = new pg.Pool({ connectionString: url, max: 8, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 15_000, ssl: external ? { rejectUnauthorized: true } : undefined });
    this.pool.on("error", (e) => console.error("Postgres connection lost:", e.message)); // the pool reconnects by itself
  }

  prepare(sql: string): Statement {
    return new Statement(this.pool, toPostgres(sql));
  }

  /** All statements in one transaction: every one applies, or none does. */
  async batch(statements: Statement[]): Promise<Result<unknown>[]> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const out: Result<unknown>[] = [];
      for (const s of statements) out.push(await s.on(c));
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }
}
