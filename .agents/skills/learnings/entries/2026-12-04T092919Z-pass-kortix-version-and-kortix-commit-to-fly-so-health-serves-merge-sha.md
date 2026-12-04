---
recorded: 2026-12-04T09:29:19Z
incident_date: 2026-12-04
---
# Pass KORTIX_VERSION and KORTIX_COMMIT to the Fly API machine so /health serves the merge SHA

**Rule:** On any `dosco-api` (Fly) deploy, after `flyctl deploy`, re-run `flyctl secrets set KORTIX_VERSION=<X.Y.Z> KORTIX_COMMIT=<merge-sha> -a dosco-api --access-token <token>`; KORTIX_COMMIT is not auto-derived and not persisted across later deploys. Never claim /health serves the merge SHA from a successful deploy alone.

**Trigger surface:** Deploying apps/api to Fly `dosco-api`; asserting /health or /health/ready serves the merge SHA; reading /health `version`/`commit`.

**Incident:** 2026-12-04, PR #2, `dosco-api`. After `flyctl deploy` + `release_command` migration success and `/health`+`/health/ready` 200, `/health` returned `version:"dev"`, `commit:"unknown"` because `KORTIX_VERSION`/`KORTIX_COMMIT` were not passed to the Fly build (documented `live-deploy` §10). A transient Fly Machines network error on `flyctl secrets set` reported "secrets were updated, but deployment failed"; secrets persisted and `/health` then served `version:"0.16.10"`, `commit:<merge-sha>`. No data impact.

**Enforcement:** none yet: assert `/health` `commit == merge SHA` in a post-deploy smoke; `live-deploy` §10 records the manual step; verified once via `curl https://api.dosco.live/health`.