import pg from 'pg';

/** Runs the `sql` steps of a level's setup and fixtures against the game's Postgres. */
export interface SqlExecutor {
  /** One simple query, no parameters: the text may hold several statements separated by semicolons. */
  query(text: string): Promise<void>;
  /** Ends the pool if it was ever created; a never-used executor has nothing to close. */
  close(): Promise<void>;
}

/** The slice of `pg.Pool` the executor uses, so a test can pass a stub. */
export interface SqlPoolLike {
  query(text: string): Promise<unknown>;
  end(): Promise<void>;
  on?(event: 'error', listener: (err: Error) => void): unknown;
}

/**
 * A lazy executor: the pool (max 2) is created on the first `query`, so an engine that never meets a `sql` step
 * never connects to Postgres. `makePool` is a test seam.
 */
export function createSqlExecutor(
  databaseUrl: string,
  makePool: (url: string) => SqlPoolLike = (url) =>
    new pg.Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 3000 }),
): SqlExecutor {
  let pool: SqlPoolLike | undefined;
  let closed = false;
  return {
    async query(text) {
      if (closed) throw new Error('the SQL executor was closed');
      if (!pool) {
        pool = makePool(databaseUrl);
        // An idle client dying must not crash the engine; the next query reports the problem.
        pool.on?.('error', () => undefined);
      }
      await pool.query(text);
    },
    async close() {
      closed = true;
      const p = pool;
      pool = undefined;
      if (p) await p.end();
    },
  };
}
