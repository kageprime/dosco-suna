/**
 * A bounded wait for best-effort touch writes on hot singleton rows.
 *
 * The 2026-11-28 `db_pool_busy` investigation measured four touch UPDATEs with
 * a mean of 8–89 ms but a max of 19.5–24.6 s. `lock_timeout` was `0`, so a
 * writer blocked on another transaction's row lock waited until the 25 s
 * `statement_timeout`. That blocked writer held one pool connection AND one
 * admission slot for the whole wait. A single 24 s stall removed a slot from a
 * 12-slot gate long enough to reject a burst of page-load requests.
 *
 * The value each write stores is recomputed on the next tick, so losing one
 * write to a lock timeout is safe. The timeout must be transaction-scoped:
 * Supavisor in transaction-pooling mode rejects unknown startup parameters
 * (`08P01`), and a session-level `SET` would leak onto a shared backend.
 *
 * Callers already inside a transaction keep their own timeout. `SET LOCAL`
 * issued inside a savepoint survives the savepoint's release and would leak
 * into the enclosing transaction.
 */
import { sql } from 'drizzle-orm';
import { db, isInDbTransaction, withDbTransaction } from './db';

/** Long enough for a normal lock handoff, short enough not to pin a slot. */
export const BEST_EFFORT_LOCK_TIMEOUT_MS = 3_000;

/** PostgreSQL `lock_not_available`, raised when `lock_timeout` expires. */
export const PG_LOCK_NOT_AVAILABLE = '55P03';

const lockTimeout = sql.raw(`'${BEST_EFFORT_LOCK_TIMEOUT_MS}ms'`);

export function isLockTimeoutError(error: unknown): boolean {
  // postgres.js rejects a blocked statement with a plain Error whose `cause`
  // carries the Postgres error and its SQLSTATE. A driver wrapper may nest
  // causes further, so walk the chain instead of reading only `error.code`.
  let current: unknown = error;
  const seen = new Set<unknown>();
  while (typeof current === 'object' && current !== null && !seen.has(current)) {
    seen.add(current);
    if ((current as { code?: unknown }).code === PG_LOCK_NOT_AVAILABLE) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Run one best-effort write with a 3 s row-lock budget.
 *
 * Returns `null` when the lock could not be acquired in time; rethrows every
 * other error. The caller must treat `null` as "skip this touch" — the next
 * renewal writes the same value.
 */
export async function withBoundedRowLock<T>(work: () => Promise<T>): Promise<T | null> {
  if (isInDbTransaction()) return work();
  try {
    return await withDbTransaction(async () => {
      await db.execute(sql`SET LOCAL lock_timeout = ${lockTimeout}`);
      return work();
    });
  } catch (error) {
    if (isLockTimeoutError(error)) return null;
    throw error;
  }
}
