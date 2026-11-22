# YouTube analytics in the CMS

**Unified Analytics → YouTube** adds private channel-owner reporting to `https://admin.rayanfm.net`. Employee Profiles, Website analytics, Live radio, and the public Programs catalog keep their existing connections. This runbook covers `server/cms/youtube-oauth.mjs`, `server/cms/youtube-analytics.mjs`, and the protected routes in `server/cms/worker.mjs`.

## Connection checkpoint — November 22, 2026

The **YouTube Analytics API** and **YouTube Data API v3** are enabled in Google Cloud project **`rayan-fm-contact`**. The owner created the dedicated **Rayan FM CMS – YouTube Analytics** web client, with the protected callback below. Its client secret and a new 32-byte encryption key were installed privately in CMS Worker secrets, preserving the existing Access/GA4 settings. Migration `0003_youtube_oauth.sql` was applied to the dedicated production CMS database. The owner completed consent, and the production CMS verified the pinned channel, read-only monetary permission, a real seven-day activity/revenue report, and an available live check with no active broadcast. The Google OAuth audience is External / In production. Extended-range validation is recorded separately below; no audience or earnings figures are fixed in this runbook.

The only supported channel is **@RayanFMRadio**, ID **`UCjCoA6w1QXUVmUfTqhPt8Yw`**. The callback verifies the authorized account's `channels.list(mine=true)` response contains this channel before saving a connection. A different channel is rejected, including when the Google account has access to several channels. [YouTube channel reporting](https://developers.google.com/youtube/analytics/channel_reports).

## Separate credentials and responsibilities

| Connection | Purpose | Credential |
| --- | --- | --- |
| Cloudflare Access | Sign the approved manager into the CMS | Existing Google identity client and verified Access JWT |
| Website / GA4 | Read website-stream reports | Existing Analytics Viewer service account |
| Public YouTube catalog | Synchronize public videos/playlists for Programs | Existing separate YouTube Worker and server-side API key |
| CMS YouTube analytics | Read the owner's channel performance and optional revenue | New dedicated web OAuth client and owner-granted refresh token |

The CMS manager remains **`rayanfm90.2@gmail.com`**. Signing into Access does not grant YouTube analytics access. The owner must separately authorize a Google/Brand Account that actually owns the pinned channel; a GA4 service account cannot replace that channel authorization. The public catalog's API key is not used for these owner reports. [YouTube Analytics authorization](https://developers.google.com/youtube/analytics/guides/authorization).

The connection requests these read scopes:

```text
https://www.googleapis.com/auth/youtube.readonly
https://www.googleapis.com/auth/yt-analytics.readonly
https://www.googleapis.com/auth/yt-analytics-monetary.readonly
```

The monetary scope is optional: the manager can connect without it. The first two support channel identity, activity reports, and video metadata. Live monitoring uses `youtube.readonly`; it does not request broadcast-management permissions. [Reports API](https://developers.google.com/youtube/analytics/reference/reports/query), [live-broadcast read scopes](https://developers.google.com/youtube/data/live/reference/rest/v3/liveBroadcasts/list).

## Configuration and Google setup

Use a **dedicated Web application OAuth client** in `rayan-fm-contact`. Keep the existing Access and contact-service clients intact. Register this exact authorized redirect URI, including its protected `/api/admin/` path:

```text
https://admin.rayanfm.net/api/admin/oauth/youtube/callback
```

Configure the consent screen/audience and owner access for the intended deployment, then enable the scopes above. An external OAuth app left in **Testing** can have refresh tokens expire after seven days with these YouTube scopes; production publishing and any required verification must follow Google's requirements. [Web-server OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server), [refresh-token expiration](https://developers.google.com/identity/protocols/oauth2#expiration).

| Setting | Location | Required value or format |
| --- | --- | --- |
| `CMS_YOUTUBE_CHANNEL_ID` | CMS Worker variable | `UCjCoA6w1QXUVmUfTqhPt8Yw`; already pinned in Wrangler configuration |
| `CMS_YOUTUBE_CLIENT_ID` | CMS Worker variable | New dedicated client ID ending in `.apps.googleusercontent.com` |
| `CMS_YOUTUBE_CLIENT_SECRET` | CMS Worker secret | Secret for that dedicated client |
| `CMS_OAUTH_ENCRYPTION_KEY` | CMS Worker secret | Cryptographically random **32 bytes**, encoded as **43 unpadded base64url characters** |
| `CMS_DB` | Existing D1 binding | Dedicated `rayan-fm-cms` database, with migration `0003` applied |

Existing Access settings and `CMS_CSRF_SECRET` remain required. The redirect URI is fixed in server code; there is no browser-selectable callback or channel. The local placeholder file is `deployment/cms/.dev.vars.example`; real `.dev.vars` files are ignored. Local work still requires valid Access authentication and does not replace the production callback registration.

Set non-secret variables in `deployment/cms/wrangler.jsonc`. Supply secrets through private Wrangler prompts, not command arguments, public files, `VITE_` variables, screenshots, or Git:

```sh
npx wrangler secret put CMS_YOUTUBE_CLIENT_SECRET --config deployment/cms/wrangler.jsonc
npx wrangler secret put CMS_OAUTH_ENCRYPTION_KEY --config deployment/cms/wrangler.jsonc
```

Generate and retain the encryption key through an owner-private credential workflow. Replacing it makes previously encrypted refresh tokens unreadable unless they are re-encrypted with the original key; reconnecting the owner establishes a new encrypted credential. The OAuth client secret and encryption key are separate secrets. [Worker secret storage](https://developers.cloudflare.com/workers/configuration/secrets/).

## Migrate and release

Apply **`deployment/cms/migrations/0003_youtube_oauth.sql` before deploying the Worker that uses these routes**. It adds `cms_oauth_states`, its expiry index, and `cms_oauth_connections`. It does not modify staff profiles, portraits, audit history, GA4 configuration, or the separate public YouTube catalog database. Do not re-import staff as part of this release.

```sh
npm run cms:d1:migrate:local
npm run test:cms
npm run test:cms:ui
npm run type-check
npm run cms:worker:build

# Apply pending migrations to the intended production CMS database first:
npm run cms:d1:migrate:remote
# After installing the new client configuration and private secrets:
npm run cms:deploy
```

The existing migration commands use the CMS-specific Wrangler configuration and `CMS_DB` binding. Review pending migrations before the production step. Secrets can be configured separately; the module remains disconnected until valid configuration and owner consent both exist. [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/).

Keep the entire callback and reporting namespace inside the existing Google-only Access application. Public `/api/staff`, `/media/…`, and `/api/radio/status` remain outside it.

## Protected routes and connection flow

Every route below independently authenticates the approved Access identity. Responses are private and not stored by the browser; no YouTube token appears in their JSON.

| Method and path | Purpose |
| --- | --- |
| `GET /api/admin/oauth/youtube/status` | Return setup/connection state, verified channel metadata, granted scopes and monetary-scope availability; no query parameters |
| `POST /api/admin/oauth/youtube/connect` | Start owner authorization with JSON `{ "monetary": true }` or `false`; requires exact same origin and session-bound `X-CSRF-Token` |
| `GET /api/admin/oauth/youtube/callback` | Fixed Google redirect; consume the browser-bound state once, exchange the code, verify the channel and store the encrypted refresh token |
| `GET /api/admin/analytics/youtube?range=28d` | Combined historical report; accepted ranges are `7d`, `28d`, `90d`, default `28d`; optional `refresh=1` |
| `GET /api/admin/analytics/youtube/live` | Current live-monitor result; no query parameters |

In the dashboard, choose **Connect YouTube**, optionally include monetary reports, select the channel-owner account and grant consent. The Worker requests offline access and uses PKCE. A ten-minute, one-use state record is bound to both the authenticated Access subject and a `Secure; HttpOnly; SameSite=Lax` host cookie. The Google callback is allowed as cross-site navigation because its state/cookie/identity checks provide the binding; ordinary reporting requests reject cross-site origins.

The callback clears its cookie, uses `Referrer-Policy: no-referrer`, and redirects to the YouTube dashboard with a fixed success/failure reason. It does not echo Google's code, tokens, error text, state, or a requested external return URL. [OAuth authorization-code flow](https://developers.google.com/identity/protocols/oauth2/web-server).

## Storage and logging

D1 stores the verified channel/client metadata, granted scopes, connection revision, timestamps and manager email. Refresh tokens and temporary PKCE verifiers are encrypted with **AES-256-GCM**, random IVs, and purpose-specific authenticated data. State/browser lookup values are hashed. Access tokens and report caches stay in Worker memory. **No historical analytics snapshots or revenue reports are written to D1.**

Refreshing coalesces concurrent requests within an isolate. Google's returned scopes are authoritative when present; narrowed grants and rotated refresh tokens are saved with revision checks. A concurrent reconnect cannot overwrite a newer credential. Revoked or unreadable credentials require reconnecting YouTube rather than changing the CMS login.

OAuth callback URLs contain a temporary authorization code. Keep `observability.logs.invocation_logs: false` and traces disabled in the CMS Wrangler configuration; sanitized custom event/error codes remain available. Do not add request URLs, cookies, headers, authorization bodies, tokens or raw Google responses to console logs, tails, traces or application error messages. This does not claim control over Google's or Cloudflare Access's own service logs. [Cloudflare invocation logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/#invocation-logs).

## Reporting periods and metric interpretation

Historical ranges cover the last **7, 28 or 90 completed Pacific calendar days**, ending yesterday in `America/Los_Angeles`, including daylight-saving changes. The worker sends explicit start/end dates to YouTube. The daily chart includes only returned rows; it does not fill absent dates with zero. YouTube can stop a response earlier than the requested end date when one of its requested metrics is delayed. `period.dataThrough` therefore remains `null`, rather than claiming the requested end date is confirmed complete. [YouTube time dimensions](https://developers.google.com/youtube/analytics/dimensions#time-periods), [report data availability](https://developers.google.com/youtube/analytics/reference/reports/query).

The overview includes `views`, `estimatedMinutesWatched`, `subscribersGained`, `subscribersLost`, `averageViewDuration`, `likes` and `comments`. Watch hours are minutes divided by 60; average view duration is measured in seconds. Subscriber gains/losses describe the selected period, not the channel's current subscriber total. Top videos include views, watch time, average duration, likes and comments; countries show views and watch time. Preserve signed integer `likes` adjustments returned by Google rather than rejecting a whole historical report or clamping them to zero. Other activity measurements retain their nonnegative validation. Public titles/thumbnails are enriched with an exact-ID Data API request, with channel ownership checked. Missing/deleted/private metadata remains `null` without discarding valid performance rows. [Metric definitions](https://developers.google.com/youtube/analytics/metrics), [supported channel reports](https://developers.google.com/youtube/analytics/channel_reports).

A valid response with no summary rows yields `null` metrics and empty tables. A returned numeric zero stays zero. Failed activity requests return a structured error; failed monetary requests leave the activity report available and mark the revenue section unavailable. The expandable monthly table groups only returned daily rows inside the selected dates, shows the reported-day count, and labels partial months and processing gaps. Any unknown daily metric keeps that month's subtotal unknown; missing days are not filled with zero, and average durations are not summed.

Revenue is a separate optional query in **USD**. It includes `estimatedRevenue`, `estimatedAdRevenue`, `monetizedPlaybacks`, `cpm` and `playbackBasedCpm`. It requires both the monetary grant and an eligible monetized channel; a 403 alone cannot establish whether the cause is missing permission or channel monetization status. Estimates can be adjusted and are not final payouts. The displayed effective RPM is `estimatedRevenue / views × 1000` only when reported revenue exists and views are greater than zero; otherwise it is `null`. Activity and monetary availability can lag differently, so treat this as an estimate for the requested window. [Revenue metrics](https://developers.google.com/youtube/analytics/metrics), [monetary access requirements](https://developers.google.com/youtube/analytics/channel_reports).

Revenue states distinguish `available`, `not_authorized`, and `unavailable`. `monetary_scope_required` means the grant was not requested/received; `no_data` means a successful monetary query returned no row. Neither becomes invented zero earnings.

## Caches, live monitoring and quota

Historical reports cache for **15 minutes per isolate**, with concurrent request coalescing. Cache identities include the channel, credential/scopes, range and current Pacific reporting day. Manual `refresh=1` has a **60-second cooldown**; rotating credentials or crossing Pacific midnight cannot reuse the previous identity/window. Google failures use bounded timeouts and limited transient retries; long quota waits return a safe error instead of holding a request open.

An uncached historical load uses four activity reports, optionally one monetary report, and one batched `videos.list` request when ranked IDs exist. Video metadata failure does not erase the analytics rows. Avoid repeated manual refreshes while resolving a quota error; the reports and public catalog have independent credentials and workloads. [YouTube quota guidance](https://developers.google.com/youtube/v3/determine_quota_cost).

Live monitoring has its own **30-second cache**, including unavailable results. It calls `liveBroadcasts.list` for up to five active broadcasts, then retrieves exact-ID `videos.list` details. It does not use quota-heavy `search.list`. A successful empty list means no active broadcast was returned; permission/live-feature errors mean unavailable. Missing or hidden concurrent-viewer counts remain `null`, actual zero remains zero, and ended streams are excluded. This current reading is separate from historical views and SHOUTcast listeners. [Live broadcast listing](https://developers.google.com/youtube/data/live/reference/rest/v3/liveBroadcasts/list), [live video details](https://developers.google.com/youtube/v3/docs/videos#liveStreamingDetails).

## Connection verification and troubleshooting

After configuration and owner consent, verify the protected status response reports the exact channel ID. Load each historical range once and compare with YouTube Studio using the same Pacific date window and metric definitions. Check that real zeros, no-data nulls, unavailable revenue, and delayed daily rows render correctly. Open the live monitor and distinguish an empty active list from a permissions failure; no broadcast needs to be started for verification. Confirm anonymous requests still require Access and that public staff, Programs, website reports and radio status continue working.

| Error or state | Check |
| --- | --- |
| `configured: false` / `youtube_analytics_not_configured` | Dedicated client ID, secret, encryption-key format and pinned channel configuration |
| `youtube_analytics_not_connected` | Complete owner consent in the CMS |
| `youtube_analytics_reconnect_required` | Revoked/expired grant, changed client credentials or unreadable encrypted token; reconnect YouTube |
| `youtube_analytics_channel_mismatch` | Select the account/Brand Account that owns the pinned channel |
| `youtube_analytics_scope_required` | Required read permissions were denied or narrowed |
| Revenue `not_authorized` / `unavailable` | Inspect the safe reason; missing monetary scope, permission denial and no data are distinct |
| `youtube_analytics_refresh_limited` / `youtube_analytics_rate_limited` | Respect cooldown/`Retry-After`; avoid repeated refreshes |
| `youtube_oauth_state_invalid` | Restart Connect in the same browser/session; state expires after ten minutes and is single-use |
| Callback `connection_failed` | Verify exact registered redirect URI, API enablement and private client settings; do not expose raw callback URLs in diagnostics |

## Production verification — November 22, 2026

The approved manager's browser loaded real reports for all three completed-day ranges: November 15–21 (7 days), October 25–November 21 (28 days), and August 24–November 21 (90 days). All requests remained pinned to the verified channel. The CMS displayed actual activity, daily trends, ranked videos, audience countries and a successful monetary response; no illustrative figures were used. Monetary values are provider estimates, including explicitly returned zeroes, and no private audience/revenue totals are recorded here. The live lookup returned an available response with no active broadcast.

Extended reports exposed a negative `likes` adjustment in Google's daily data. The parser and UI now preserve signed integer likes while rejecting fractional/unsafe values and retaining nonnegative checks for other activity metrics. Structural failure diagnostics record only known field/stage/type information, never report values or raw provider bodies. A separate same-date YouTube Studio reconciliation remains a reporting review step; API and dashboard verification do not claim that independent comparison.

Anonymous analytics endpoints still redirect to Google-only Cloudflare Access. Post-release checks confirmed the public staff feed retained four profiles and public radio status returned `Rayan FM`. The radio status was temporarily unavailable during an earlier check, recovered after deployment, and passed subsequent individual and concurrent requests. Safe runtime exception classification and missing-snapshot handling were added; the transient cause was not established. No source encoder or stream-service restart was performed.

All 88 CMS integration tests and 84 dashboard tests passed, along with full type checking, lint and the CMS/Worker production build. Existing GA4 and CMS security secrets were preserved. No staff reseed, public Programs API change, report-history import or broadcast action was part of this release.
