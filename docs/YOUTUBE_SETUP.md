# Rayan FM YouTube program catalog

The Vue website stays on GitHub Pages. The Programs page reads a separate Cloudflare Worker and D1 catalog for the public uploads and playlists of **@RayanFMRadio**. Videos play on YouTube; this application stores metadata and thumbnail URLs, never video or audio files. The contact API, its D1 database, and Gmail/Contacts authorization are separate.

The backend lives in `server/youtube/`, deployment configuration and migrations in `deployment/youtube/`, and backend tests in `tests/integration/youtube/`. `scripts/youtube/check-deployment.mjs` implements the read-only release check exposed by `npm run youtube:worker:check`.

For coordinated Cloudflare releases, resource checks, explicit local/remote migration commands, and local Worker development, see the [Cloudflare backend runbook](CLOUDFLARE.md).

## Resources

| Resource | Configuration |
| --- | --- |
| Worker | `rayan-fm-youtube-api` |
| Public API origin | `https://rayan-fm-youtube-api.rayanfm902.workers.dev` |
| Cloudflare account | `935ae780b38a3e9c6483c67a47bd08da` |
| D1 | `rayan-fm-youtube`, ID `7d061262-7652-438f-9b19-82881788d04f`, binding `YOUTUBE_DB` |
| Queue | `rayan-fm-youtube-sync`, binding `YOUTUBE_SYNC_QUEUE` |
| Configuration | `deployment/youtube/wrangler.jsonc` |
| Google Cloud project | **Rayan FM Stream**, ID `rayan-fm-stream` |
| Secret | `YOUTUBE_API_KEY`, restricted to YouTube Data API v3 |
| Pinned channel | `UCjCoA6w1QXUVmUfTqhPt8Yw` |
| Pinned uploads playlist | `UUjCoA6w1QXUVmUfTqhPt8Yw` |

The D1 database and Queue were created on November 17, 2026. The owner created the restricted key, which is saved as an encrypted production Worker secret. The first complete import published 293 public videos and 10 playlist categories. Reuse these resources; do not recreate them for an ordinary release.

## Google API key

In the intended Google Cloud project, enable **YouTube Data API v3**. Create an API key and restrict it to that API. This is a server-side key; browser website-referrer restrictions are unsuitable for Worker requests. No visitor OAuth, station Gmail authorization, OAuth client secret, or service account is used by this integration. [Google authorization guide](https://developers.google.com/youtube/data/guides/authentication).

For owner-assisted setup, save the key only in the ignored, owner-readable repository-root file `.youtube-api.env.local`:

```dotenv
YOUTUBE_API_KEY=your_actual_key
```

Do not put it in tracked `.env`, any `VITE_` variable, browser source, GitHub Pages variables, logs, or a command argument. The private file is excluded from Git and Docker. For production, use Wrangler's hidden prompt to place the value in the Worker secret store:

```sh
npx wrangler secret put YOUTUBE_API_KEY --config deployment/youtube/wrangler.jsonc
```

The client sends the key in an `X-Goog-Api-Key` header and reports only bounded error codes. It calls documented YouTube Data API v3 list endpoints and never uses the contact workflow's Google credentials.

## Import and synchronization

The first run resolves `forHandle=RayanFMRadio` through `channels.list`, then stores the channel and uploads-playlist IDs. Both identifiers are pinned in backend configuration as `YOUTUBE_CHANNEL_ID` and `YOUTUBE_UPLOADS_PLAYLIST_ID`; the backend rejects a different channel or uploads playlist. Public requests cannot select another handle, channel, API key, or upstream URL.

A full run follows every uploads page and every public-playlist page with `maxResults=50`, then follows every playlist's membership pages. Video details are fetched in batches of at most 50. Only public videos whose `snippet.channelId` matches the resolved station channel enter the published catalog. Duplicate IDs are collapsed. Playlist IDs identify categories; relationships permit a video in multiple playlists. All Videos includes eligible videos without any playlist. Sorting uses the video's own publication date and video ID as a stable tie-breaker, not its date of addition to a playlist.

The Queue processes one persisted work unit per invocation. A D1 lease serializes consumers and Cron, with fenced checkpoints and durable retries. Staging tables keep incomplete work separate from the public catalog. Publication merges the completed run atomically; a temporary failure leaves the last successful catalog available.

The once-per-minute Cron is a recovery heartbeat. It makes no YouTube requests when synchronization is not due. It starts an incremental update hourly and a full refresh when the previous full run is at least 24 hours old:

- Hourly: scan the recent uploads prefix through a fully known batch; fetch new IDs; enumerate all public playlists and every membership page, including same-count replacements. Compact JSON page records avoid copying all membership rows on each hourly check. Complete playlist scans reconcile categories and memberships only after the entire run succeeds.
- Daily: enumerate the complete uploads catalog and refresh every video's metadata and availability. Remove missing, private, or foreign-channel videos only after this full run completes successfully.
- Failed work retains its cursor and uses backoff. Duplicate Queue messages do not repeat a completed work unit. Cron recovers missed wake-ups and expired leases.

Cached YouTube metadata expires after 30 days. Cron deletes expired published records and abandoned staged runs even when Google is unavailable; public queries and HTTP cache lifetimes also exclude data at its expiry. Completed jobs and staging records are removed after publication. [YouTube storage policy](https://developers.google.com/youtube/terms/developer-policies/#e.-handling-youtube-data-and-content).

## Website API

| Endpoint | Behavior |
| --- | --- |
| `GET /api/programs` | Station identity, playlist categories with eligible counts, total videos, synchronization date, publication status |
| `GET /api/videos?limit=18` | First page of All Videos, newest publication first |
| `GET /api/videos?limit=18&category=PLAYLIST_ID` | A playlist's videos |
| `GET /api/videos?limit=18&cursor=OPAQUE_CURSOR` | Continue the same category and catalog version |
| `GET /api/health` | Safe configuration/publication status, channel ID, last successful sync/full-sync dates, background-sync status, bounded error code |

Limits are 1–24 videos per page. Unknown or repeated parameters are rejected. Cursors are opaque, filter-bound, and invalidated when a new catalog version is published; the frontend handles `409 catalog_changed` by refreshing the current category. APIs serve D1 data only and cannot be used to trigger synchronization or spend YouTube quota. CORS allows exactly `https://rayanfm.net` and `https://www.rayanfm.net`. Cached responses last at most five minutes and never extend past metadata expiry. Errors and health responses are not cached.

## Vue behavior and privacy

`VITE_YOUTUBE_API_BASE_URL` contains only the public Worker origin. On GitHub Pages, the workflow supplies that origin at build time. Local Vite development can leave it empty and proxy `/api/programs` and `/api/videos` to Wrangler on `127.0.0.1:8788`; the existing `/api/contact` proxy remains separate.

The public Programs page displays the CMS station directory only; it does not mount the channel-wide YouTube catalog. Individual program detail pages with linked playlists retain their episode catalogs and YouTube thumbnails. The channel-wide catalog component is retained for future use. A nonblocking notice links the site's Privacy Policy, YouTube Terms, and Google Privacy Policy; no Google sign-in is requested. The retained channel-wide catalog component displays All Videos followed by the channel’s public playlist categories, 18 initial cards, and Load More. It keeps the source titles, displays publication dates and full-video durations, attributes YouTube, and labels embedded excerpts as one-minute previews.

Selecting a recorded video preview stops the live-radio player and mounts one responsive YouTube privacy-enhanced iframe. Its viewport is at least 200×200 pixels, with native controls, inline mobile playback, and fullscreen support. The official `end=60` parameter bounds the excerpt to the first minute of video content. The IFrame API loads only after selection, checks the content position, and removes the iframe when the preview ends. Pausing or buffering does not consume the preview; seeking to or beyond the end finishes it. The page then offers Continue watching on YouTube, starting at the preview boundary, without redirecting automatically. Shorter videos finish at their own end. Live, upcoming, and non-embeddable videos link directly to YouTube. If the API cannot initialize, the iframe is removed and the direct link remains available.

The API attaches once the iframe finishes navigating, using the explicit `https://www.youtube-nocookie.com` host and the exact page origin. Initial blank-document loads are ignored. A 15-second timeout covers stalled navigation and player readiness; closing a pending preview cancels its timers and prevents late initialization. Local loopback pages do not load the production Tag Manager container, whose automatic video listener would otherwise attach another API player before navigation completes.

Closing the video never automatically restarts the radio. Hide YouTube videos stops playback, cancels requests, and removes the catalog and thumbnails. Show YouTube videos reloads them. This visibility choice applies to the current page and does not erase requests already received by Google. Videos are always served by YouTube; the station does not proxy or rehost their media. The documented excerpt boundary is a presentation feature, not access control or a guarantee about YouTube's media buffering. [YouTube player parameters](https://developers.google.com/youtube/player_parameters#end), [IFrame API](https://developers.google.com/youtube/iframe_api_reference).

Privacy and Terms pages disclose YouTube API Services, metadata storage/expiry, third-party requests, cookies/advertising, and links to Google's Privacy Policy and YouTube's Terms. [YouTube developer policies](https://developers.google.com/youtube/terms/developer-policies/), [player requirements](https://developers.google.com/youtube/terms/required-minimum-functionality).

## Checks and deployment

```sh
npm run test:youtube
npm run test:youtube:ui
npm run type-check
npm run youtube:worker:build
npm run youtube:d1:migrate -- --remote
npm run youtube:worker:deploy
npm run youtube:worker:check -- https://rayan-fm-youtube-api.rayanfm902.workers.dev
```

Apply schema migrations and configure the secret before waiting for initial synchronization. Inspect `youtube_state` and job counts until the first complete catalog is published; new Cron triggers can take up to 15 minutes to propagate. Do not publish the Vue change against an unfinished catalog. The Pages workflow requires the deployed catalog check to pass before it replaces the website.

```sh
VITE_YOUTUBE_API_BASE_URL=https://rayan-fm-youtube-api.rayanfm902.workers.dev \
VITE_CONTACT_API_BASE_URL=https://rayan-fm-contact-api.rayanfm902.workers.dev \
npm run build:static
npm run test:seo
npm run test:seo:unit
```

The readiness check makes five cached GET requests, validates publication, station identity, timestamps, pagination, metadata, and both CORS origins. It never initiates synchronization or calls Google. Mocked tests cover complete pagination beyond 50 items, multiple categories, uncategorized videos, private/foreign/non-embeddable videos, interrupted runs, same-count playlist changes, deletion, retention, quota, cursor changes, automatic catalog loading, visibility controls, filtering races, preview limits, and player fallback. A passing automated test is distinct from real browser/mobile playback verification.

### CMS synchronization dashboard

After deployment, open [YouTube Sync](https://admin.rayanfm.net/#/youtube-sync) as the authorized CMS administrator. The dashboard reads the current D1 state every five seconds while visible: last successful and full sync, next scheduled sync, published catalog counts, discovered job progress, recent sanitized error codes, and the catalog's daily quota consumption (Pacific quota day). The denominator of progress may grow as upstream pages are discovered. The quota is this catalog's internal usage, not the entire Google Cloud project's usage across applications.

**Sync Now** requests the standard incremental sync (or full scan when due). A private named Worker service binding connects the CMS to the YouTube Worker; the public catalog endpoints remain read-only. The CMS requires the existing administrator identity, same-origin requests and CSRF protection. The database atomically rejects duplicate requests, active runs, daily quota exhaustion and requests within five minutes of the previous manual sync. A queued request survives Queue delivery failures because the minute cron observes the durable due time. Recent error codes are retained for 30 days (latest 30 displayed); errors from before the migration are not reconstructed.

Deploy in this order so the new private entrypoint and database schema exist before the CMS uses them:

```sh
npm run youtube:d1:migrate:remote
npm run youtube:worker:deploy
npm run cms:deploy
```

Then sign in to the dashboard, confirm that status and quota load, request one sync, observe the progress and verify that `syncedAt` advances and the newly published playlist appears in the public catalog. Do not repeat the manual request while a run is in progress.

For local Worker development, apply migrations with `--local` and store development-only values in ignored `deployment/youtube/.dev.vars`. Use only a development copy of the API key; do not copy a secret into the public site. Run `npm run youtube:worker:dev` beside `npm run dev`.

## Monitor usage and failures

Keep the account on Workers Free. No paid plan, billing upgrade, or paid resource is part of this implementation. The existing contact service shares account-wide Cloudflare allowances. Current relevant Free limits are 100,000 Worker requests/day, 10 ms CPU per invocation, 50 D1 queries per invocation, 100 SQL bindings per statement, 5 million D1 rows read/day, 100,000 rows written/day, 500 MB per D1 database, and 10,000 Queue operations/day. Measure actual row writes including index maintenance, CPU, and retries; catalog size and traffic determine whether usage fits. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/).

The sync reserves YouTube quota before each API call and caps its own daily budget at 10,000 units using the Pacific quota day. Other API keys in the same Google Cloud project also consume that project's quota; compare the internal count with Google Cloud metrics. All catalog list calls cost one unit; this implementation does not use `search.list`. [YouTube quota costs](https://developers.google.com/youtube/v3/determine_quota_cost).

Use read-only D1 queries and redacted Worker events for operations:

```sh
npx wrangler d1 execute YOUTUBE_DB --remote --config deployment/youtube/wrangler.jsonc \
  --command "SELECT channel_id,catalog_version,synced_at,last_full_at,next_sync_at,active_run_id,last_error FROM youtube_state WHERE id=1; SELECT status,kind,COUNT(*) AS total FROM youtube_jobs GROUP BY status,kind; SELECT day,units FROM youtube_quota ORDER BY day DESC;"
```

Investigate prolonged active runs, `quota_exhausted`, `youtube_http_403`, publication age over 26 hours, Queue backlog, `exceededCpu`, D1 quota errors, and approaching metadata expiry. Do not bulk-delete checkpoints or manually publish partial staging data. Fix credentials/quotas and let durable jobs resume; preserve the last complete catalog until its required expiry.

## Measured production baseline

The first complete catalog was published at **2026-11-18 04:52:52.738 UTC** (November 17 in Denver). Read-only checks after publication found:

| Measurement | Observed value |
| --- | --- |
| Public videos | 293 |
| Public playlist categories | 10 |
| Eligible playlist memberships | 170 |
| Videos outside every playlist | 123, retained in All Videos |
| Cached playlist-membership pages | 11 |
| Internal YouTube quota reservations | 27 units |
| D1 size | 491,520 bytes, about 0.47 MiB |
| Active run, pending jobs, temporary staging records | None |
| Last synchronization error | None |

All 293 videos were checked across 13 public API pages at a page size of 24; category counts also matched their complete public results. Channel and uploads-playlist pins were then deployed in Worker version `c2358608-8fe3-4f75-9721-503cb48d00f0`.

The final source deployment is Worker version `1fec11fd-1453-49e2-9c31-084716a9e9b4`. Five live readiness requests completed with `ok` outcomes, no exceptions, and 2–4 ms CPU time in the observed tail events. These are public-read measurements; synchronization and future traffic still need routine monitoring.

The D1 usage summary at the diagnostic checkpoint reported **8,872 rows read and 3,948 rows written** over its current 24-hour window, with 421 read queries and 258 write queries. These figures include bootstrap, heartbeats, and readiness/diagnostic checks; they are not a completed steady-state day's usage.

At this catalog size, an unchanged hourly check normally needs one uploads request, one playlists request, and 11 membership-page requests: about **326 YouTube units/day** when combined with one observed 27-unit full refresh. Roughly 350 bounded work units would consume about **1,050 Queue operations/day** using three operations per message. If unavailable IDs or changes require hourly scans closer to the full import, a conservative estimate is approximately **650 YouTube units and 2,100 Queue operations/day**, before unusual retries. Queue usage therefore remains below its included 10,000 operations/day for these scenarios. [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/).

For planning, the current write pattern suggests roughly **15,000 background D1 rows written/day**, including the minute heartbeat, temporary checkpoints, publication, cleanup, and index maintenance. This is an estimate to compare with actual daily metrics, not a measured billing total. Public API traffic adds reads, and the contact service and other resources share the account's Free allowance of 5 million rows read and 100,000 rows written/day. Monitor a complete day before treating the estimate as an operating baseline. [D1 pricing and row accounting](https://developers.cloudflare.com/d1/platform/pricing/).
