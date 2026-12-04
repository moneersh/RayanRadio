# CMS transfer monitor

The **Transfer monitor** on [CMS → Live radio](https://admin.rayanfm.net/#/analytics/radio) shows the tracked FTP/Google Drive sync. It is a read-only report of the sync runner; refreshing the report does not start a transfer.

## Reading the report

The queue is a snapshot from the last library scan. **Waiting** items need a stable source or another batch; **Blocked** items need review before the mirror can resolve a conflict. **Running** identifies the current operation. **Verified** means that operation passed its checks. The whole run is **Complete** only after its final verification and checkpoint commit. Copies, moves, removals and folder changes are labeled separately.

If a scan stops at the source-file guard, the first FTP recording that prevents it from continuing appears as Waiting or Blocked. Recent, otherwise valid recordings wait for stability. Empty, oversized or timestamp-less recordings are blocked for review. This is an incomplete scan, so it does not claim to show the entire queue or a fresh completed library scan.

The monitor reports operation progress. It does not display a byte percentage because the transfer engine does not currently supply live byte statistics. A successful dry run is a completed comparison: its planned changes remain queued until an apply run performs them.

Check the last scan and last report timestamps. A missing heartbeat makes an active report's status unknown; it does not prove the sync failed or that a transfer is still running. A failed run includes a safe failure category and a link to its GitHub Actions report. Scheduled runs are requested at minutes **7, 22, 37 and 52 UTC** each hour; GitHub can delay scheduled execution.

An empty monitor means reporting has not connected yet. It is not a claim that the library has no pending work. Earlier runs are not backfilled with fabricated file-level results.

## Private reporting connection

The existing sync workflow sends bounded status snapshots to the dedicated `rayan-fm-broadcast-monitor` Worker at `POST /api/internal/broadcast-sync/report`. Its only HTTP capability is authenticated report ingestion; it does not expose the CMS interface or a report-reading endpoint. It shares the CMS status table and validates GitHub's signed, short-lived identity token for the fixed station repository, sync workflow and main branch. The token audience is the exact reporting endpoint, and the token's run and attempt identifiers must match the snapshot. Only the transfer job requests `id-token: write`. This permission permits fetching an identity token; it does not grant repository write access. See [GitHub's OIDC reference](https://docs.github.com/en/actions/reference/security/oidc).

The sender identifies itself with a descriptive application User-Agent. Cloudflare recommends this for automated clients because its Browser Integrity Check can reject default library agents before a Worker runs. See [Cloudflare's workers.dev guidance](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/#browser-integrity-check-on-workersdev). Browser login and status ingestion use separate endpoints.

The CMS has no FTP or Google Drive credential for this monitor. Manager-authenticated `GET /api/admin/analytics/radio/transfers` returns the private report with `no-store` caching. Relative recording paths are plain text visible only to managers. Credentials, raw provider errors, listener information and mirror control/recovery paths are excluded from reporting and public Actions logs.

When the engine returns `deferred-run-budget`, the run report completes successfully with the unfinished operations marked waiting for the run budget. Verified operations stay verified. The pending journal remains authoritative and the next apply resumes it before starting a new batch.

Run snapshots use increasing sequence numbers so a delayed heartbeat cannot replace a newer result. The database retains a bounded recent history. Missing reporting, rejected telemetry or a CMS outage does not change the sync engine's transfer, recovery or journal decisions.

## Release and checks

Apply CMS migration `0011_broadcast_monitor.sql` before deploying the Worker. The existing broadcast workflow then supplies reports automatically on authorized main-branch runs. No shared reporting password or new FTP/Drive authorization is required.

Deploy the read-only CMS with `npm run cms:deploy` and the dedicated receiver with `npm run broadcast:monitor:deploy`. The receiver configuration is `deployment/broadcast-monitor/wrangler.jsonc`, bound to the existing CMS database. Its public surface accepts only the fixed POST route with a valid workflow identity. All report reading remains on the manager-authenticated CMS route.

GitHub logs contain a fixed delivery summary for setup, engine start/finish and finalization. It identifies disabled reporting, token-request availability, safe failure stages, response status, recognized API error codes and acknowledgment results. Tokens, raw responses and recording paths do not enter this diagnostic. The sender allows eight seconds per reporting attempt and a ten-second flush so first-use identity verification has time to finish.

Validate the shared schema, JWT claim restrictions, private read route, ordering rules and telemetry failure isolation with the CMS and broadcast integration suites. Validate the responsive monitor, polling, authentication, malformed responses, stale reports and dry-run labels with the admin UI suite. After deploying, run a normal read-only broadcast comparison to verify live reporting before relying on the monitor.
