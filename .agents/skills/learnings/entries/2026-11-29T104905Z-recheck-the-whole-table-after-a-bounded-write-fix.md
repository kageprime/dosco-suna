---
recorded: 2026-11-29T10:49:05Z
incident_date: 2026-11-28
---
# Recheck the whole table after a bounded-write fix

**Rule:** After patching the hot writes on a table, query `pg_stat_statements` again for **every** statement that touches that table, not only the statements in the original inventory. A write with a high `max_exec_time` that was missed in the first pass is still pinning admission slots.

**Trigger surface:** Any fix that wraps a subset of writes in `withBoundedRowLock`, any latency or pool-saturation investigation, and any post-deploy SQL baseline.

**Incident:** 2026-11-28, commit `aa54277d0a` bounded four touch writes with a 3 s `lock_timeout`. The cause inventory had listed four statements with 19.5–24.6 s maxima. The post-deploy baseline on 2026-11-29 listed a fifth: `delete from kortix.session_presence_leases where user_id/session_id/tab_id`, 214 calls, mean 85.9 ms, **max 18,238 ms**. It was `deleteSessionPresence` and had not been wrapped. The original inventory filtered on a subset of statement shapes and missed it. The fix is safe because a skipped tab-hide delete only leaves the lease until its own 90 s expiry.

**Enforcement:** foundations `OPS-07` locks the wrapped delete. The post-deploy baseline query must include `query ilike '%<table>%'` without additional shape filters. This entry records the rule; no automated gate runs the post-deploy SQL check yet.
