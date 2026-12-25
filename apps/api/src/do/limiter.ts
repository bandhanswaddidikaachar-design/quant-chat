/** Fixed-window rate limit kept in a Durable Object's SQLite. */
export function createLimiter(sql: SqlStorage): (bucket: string, limit: number, windowMs: number, cost?: number) => boolean {
  sql.exec("CREATE TABLE IF NOT EXISTS hits (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)");
  return (bucket, limit, windowMs, cost = 1) => {
    const now = Date.now();
    const row = sql
      .exec<{ count: number }>(
        `INSERT INTO hits (bucket, count, reset_at) VALUES (?1, ?4, ?2)
         ON CONFLICT(bucket) DO UPDATE SET
           count = CASE WHEN reset_at <= ?3 THEN ?4 ELSE count + ?4 END,
           reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END
         RETURNING count`,
        bucket,
        now + windowMs,
        now,
        cost,
      )
      .one();
    return row.count <= limit;
  };
}
