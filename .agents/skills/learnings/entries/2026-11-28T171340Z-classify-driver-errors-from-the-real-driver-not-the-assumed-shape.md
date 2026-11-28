---
recorded: 2026-11-28T17:13:40Z
incident_date: 2026-11-28
---
# Classify driver errors from the real driver, not the assumed shape

**Rule:** Before writing a classifier for a database SQLSTATE, reproduce the error with the real driver and inspect the rejected object. Walk the `cause` chain rather than reading only `error.code`. Prove the classifier with a live probe, not only with a hand-built mock error.

**Trigger surface:** Any code that catches a Postgres error and branches on `code` — lock timeouts, unique violations, serialization failures, connection failures. Any new helper that swallows an error to keep a best-effort write best-effort.

**Incident:** 2026-11-28, the `db_pool_busy` follow-up. A new bounded-lock helper checked `error.code === '55P03'`. The unit test passed because it built the error with that exact shape. The first live probe against the production database showed postgres.js rejects with a plain `Error` whose `cause` carries the SQLSTATE. The helper rethrew instead of returning `null`, so the fix would have shipped as a no-op. A second probe after the fix returned `null` in 3,220 ms and succeeded in 61 ms when the lock was free. No customer data was read or written; the probe used an advisory lock with a synthetic key.

**Enforcement:** `apps/api/src/shared/bounded-row-lock.test.ts` now builds the error with a nested `cause` and asserts a nested cause is recognized. foundations `OPS-06` locks the transaction-scoped `SET LOCAL lock_timeout`. The live advisory-lock probe procedure is recorded in this entry; there is no automated live driver-shape gate yet.
