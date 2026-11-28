---
recorded: 2026-11-28T20:27:20Z
incident_date: 2026-11-28
---
# A Fly release_command is argv, not a shell string

**Rule:** Write `release_command` as one space-separated command with no shell operators. Use `/usr/bin/env` for per-process variables and absolute script paths. Never put `cd … && …` or a pipe in it, and do not use the array form on flyctl 0.5.18.

**Trigger surface:** `fly.api.toml`, `fly.worker.toml`, any Fly `[deploy] release_command`, and any deploy that runs migrations before rollout.

**Incident:** 2026-11-28, deploying `aa54277d0a` to `dosco-api`. The image built and pushed (`deployment-01M8HTPMZ17P1M3GCMJV23R8DJ`) but the release machine died immediately. Its exit event showed `guest_exit_code: 0`, `oom_killed: false`; the log showed `failed to spawn command: cd /app && NODE_TLS_REJECT_UNAUTHORIZED=0 bun packages/db/scripts/migrate.ts up: No such file or directory (os error 2)`. flyctl had split the string on spaces into `init.cmd = ["cd", "/app", "&&", …]` and tried to exec `cd`. No rollout happened; the live machine kept the old image and stayed healthy. Changing the value to a TOML array failed config validation (`release_command of type string`). The working form is `env NODE_TLS_REJECT_UNAUTHORIZED=0 bun /app/packages/db/scripts/migrate.ts up`, verified by running the same argv inside the live machine.

**Enforcement:** foundations `OPS-03` locks the exact string. The live-deploy runbook §4.2 records the argv rule and the reason. `flyctl config validate -c fly.api.toml` must pass before deploy. A release-command failure aborts the deploy before the rolling update, so the running machine is unaffected — check its image ID before retrying rather than assuming a partial rollout.
