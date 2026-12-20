# Live radio status and CMS reporting

The existing CMS Worker reads aggregate statistics from the station's SHOUTcast service. The public player displays an estimated listener count and broadcast status; **Unified Analytics → Live radio** adds actual current, peak, unique-listener, capacity, bitrate and uptime figures for the approved manager, plus a graph of saved listener observations over the last 90 days. Private listener reporting can connect directly to the station's SHOUTcast listener API, using a local country database to estimate connection countries and identify apps/players and device types. An existing MediaCP customer API key remains supported.

## Confirmed provider service

The supplied Shoutstream support response confirms SHOUTcast `2.6.1.777`, service `332`, stream ID `1`, port `8078`, HE-AAC (AAC+) at 128 kbps / 44.1 kHz, a maximum of 1,000 simultaneous connections, HTTPS delivery and AutoDJ fallback. The primary audio endpoint is `https://broadcast.shoutstream.co.uk:8078/stream`, with the same-service proxy at `https://broadcast.shoutstream.co.uk/stream/8078`. The admin dashboard includes these configured values separately from live observations. HLS and automatic silence detection remain unconfirmed. The support response says MediaCP REST API access is unavailable for this package; the existing optional private integration remains for accounts where the provider enables it. Public metadata requires no MediaCP key and does not establish whether the source is AutoDJ or a presenter.

During this upgrade, bounded public reads confirmed that the official statistics endpoint supplies `content: audio/aacp`, `samplerate: 44100` and `bitrate: 128`, and the existing standard-port JSON feed supplies recent-track history. Those observations establish availability at check time only. The historical setup notes below describe earlier provider configuration and investigations.

On November 22, 2026, a signed-in Shoutstream review confirmed service `332`, publish name and port `8078`, under the Rayan FM account. Its **Widgets & Links** page supplies:

- Audio proxy: `https://broadcast.shoutstream.co.uk/stream/8078`
- Provider JSON feed: `https://broadcast.shoutstream.co.uk:2020/json/stream/8078`
- SHOUTcast service: `https://broadcast.shoutstream.co.uk:8078`

The proposed `https://broadcast.shoutstream.co.uk:8078/stats?sid=1&json=1` returned HTTP 200 JSON with normal TLS verification. The existing audio URL, provider JSON feed and statistics endpoint initially reported the station title **Dynamic Resonance Radio - Classic Rock**. The provider's embedded player is labeled **Rayan FM 90.2**, and the service URLs match the website configuration. The CMS uses the verified station name for its primary label and keeps raw upstream naming under collapsed provider diagnostics.

On November 22 the existing `/stream` mount's AutoDJ **Stream Name** was changed from blank to **Rayan FM**, saved successfully and verified after reopening the form. MediaCP displayed **Restart service to apply changes**. The active source was a direct Live DJ connection; its encoder must also supply the correct name when reconnecting. No broadcast restart or source disconnect was performed. [MediaCP stream-name guidance](https://www.mediacp.net/portal/knowledgebase/94/), [mount-point settings](https://www.mediacp.net/doc/audio-broadcaster-guide/mount-points/).

## API boundaries

| Endpoint | Access | Response |
| --- | --- | --- |
| `https://admin.rayanfm.net/api/radio/status` | Public, website CORS allowlist | Station branding, online status, current listeners only when enabled in the CMS, current song, normalized active source (`autodj`, `live-dj` or `null`), observation timestamp and stale flag |
| `https://admin.rayanfm.net/api/radio/metadata` | Public, the same website CORS allowlist | Current song, permitted listener count, observed bitrate/format/sample rate, safe provider artwork, recent tracks and independent freshness markers |
| `/api/radio/countries` | Public, the same website CORS allowlist | Adjusted country audience estimates, their summed `totalListeners`, observation time and stale flag |
| `/api/admin/analytics/radio` | Existing Google-only Cloudflare Access and Worker JWT validation | The same observation plus available peak/unique/capacity, bitrate/uptime, directory status and provider-reported station title |
| `/api/admin/analytics/radio/history?days=7` | The same manager authentication, same-origin GET, private response | Saved actual current/peak listener counts over 1, 7, 30 or 90 days, including gaps for missing observations |
| `/api/admin/analytics/radio/listeners` | The same manager authentication, same-origin GET, private response | Current country, app/player and device aggregates, coverage counts and connection availability |
| `/api/admin/analytics/radio/connection` | The same manager authentication; same-origin GET/POST/DELETE; CSRF required for mutations | Connection status; validate/save an encrypted SHOUTcast password or disconnect its saved CMS connection |
| `/api/admin/analytics/radio/visibility` | The same manager authentication; same-origin GET/PUT; CSRF required for PUT | Saved public listener-count visibility, revision and last-updated timestamp |
| `/api/admin/analytics/radio/schedule?date=YYYY-MM-DD` | The same manager authentication; same-origin GET; private response | Live MediaCP broadcast calendar entries overlapping one day in Asia/Damascus |

The public website remains on GitHub Pages and calls the existing Cloudflare origin, as the staff feed does. GitHub Pages cannot execute a new `/api/radio/status` route on `rayanfm.net`; a same-origin URL would require separate routing/DNS work. No public-domain routing change is needed for this integration.

Summary and listener-report endpoints accept GET without query parameters. History accepts a single `days` parameter with value 1, 7, 30 or 90, defaulting to 7. The schedule endpoint accepts exactly one ISO calendar `date` and no other parameters. Public preflight permits GET and Accept from the configured website origins; credentials are omitted. Private endpoints require same-origin access and return `Cache-Control: private, no-store`. Connection mutations also require a fresh manager-session CSRF token and consume the existing CMS write allowance. Unknown fields or query parameters cannot change the upstream URL, port or stream ID. Staff, media, website analytics and Google login retain their existing boundaries.

The public status connector fetches the fixed public SHOUTcast summary and, when `MEDIACP_API_KEY` is configured, the read-only MediaCP `GET /api/332/media-service/serviceInfo?extra=1` endpoint over HTTPS. It returns only a normalized active-source enum (`autodj`, `live-dj` or `null`) alongside existing public status fields; credentials and provider payloads never reach the browser or logs. MediaCP's API collection documents `sourceStatus` and `broadcasting.status`/`broadcasting.dj` for this endpoint. Access requires a MediaCP customer API key; unauthenticated access returns HTTP 401. Player artwork does not require this key: Shoutstream metadata markers select live artwork, and non-matching titles use Shoutstream cover art while the station is online. The endpoint is read-only and no source-control actions are used.

The separate protected listener connector uses either a server-side MediaCP customer key or the existing SHOUTcast broadcaster/source password, returning aggregates only. The CMS connection form validates the SHOUTcast password with fixed read-only HTTP requests before encrypting it in D1 with AES-GCM and the existing `CMS_OAUTH_ENCRYPTION_KEY`. The owner explicitly approved HTTP for the station's SHOUTcast administration endpoint after reviewing its HTTPS limitation: the credential and provider response are unencrypted between the Worker and SHOUTcast. The browser-to-CMS connection, public audio, public summary and MediaCP API remain HTTPS. Credentials, AuthHash, listener addresses, source addresses, raw user agents, raw upstream bodies and provider response headers never enter report responses or logs. No Google reporting credential is needed for these stream statistics.

## Public listener-count visibility

The **Show listener count on website** switch in [Live radio](https://admin.rayanfm.net/#/analytics/radio) controls the public player. Counts are hidden by default; administrators always retain the complete private report. Migration `0010_radio_visibility.sql` adds the saved setting, its revision and latest editor/time metadata. PUT accepts exactly `{ "listenersVisible": true, "revision": 1 }`, uses the existing write limit, and rejects a stale revision with HTTP 409.

The public endpoint returns `currentListeners: null` while hidden or if the visibility setting cannot be read. The player removes the count, its label and tooltip text while retaining stream status, song information and audio controls. A visible real zero still renders as zero. Visibility is read independently of the cached stream snapshot, and open website pages reflect a change on their next status refresh (normally within 30 seconds). Apply the migration before deploying the CMS Worker, and publish the public player update through the existing GitHub Pages workflow.

Public audience figures use a per-country multiplier from **2 through 6**, replacing the former fixed ×7 rule. A country receives a randomly selected integer multiplier when first observed and whenever its original provider count changes; an unchanged count retains its multiplier. A new draw can select the same multiplier again. The Worker saves the current country counts and multipliers in the separate `cms_radio_audience` snapshot so page reloads, multiple visitors and Worker restarts do not independently reroll them. Changes to a country's name or position do not reroll an entry identified by the same ISO code. A country that leaves the snapshot no longer contributes to the total.

`/api/radio/countries` returns the adjusted country counts, `totalListeners` equal to their sum, and `updatedAt`/`stale`. The public `/status` and `/metadata` endpoints use that same snapshot for `currentListeners`; clients only format the supplied numbers, without additional multiplication. The shared snapshot refreshes after 30 seconds and retains failed refreshes for at most two minutes. Public totals become unavailable when the country estimate is delayed or missing, while song information and playback remain independent. Delayed country rows show unavailable counts. The source parser includes up to 250 countries rather than stopping at ten, so later rows also contribute to the sum.

While the Live page country list is mounted, its displayed snapshot also supplies the floating player and status card totals. This keeps the visible total equal to the visible country sum despite their different polling intervals. A hidden API count remains hidden, and leaving the page restores the player's normal API total.

These figures are labeled audience estimates in Arabic and English. The protected admin summary, country/device reports and historical measurements keep the original provider values. The existing visibility switch still controls public player totals, and country breakdown availability follows the existing public country endpoint. Hidden totals remain hidden and genuine zero remains zero. Apply migration `0023_radio_audience.sql` before deploying the CMS Worker, then publish the public website and regenerated News client. Plain Vite development proxies country reads to the CMS so it uses the same estimator; `npm run dev:cloudflare` uses the local Worker and local D1 migrations.

## Public metadata and recent tracks

`GET /api/radio/metadata` accepts no query parameters and returns only:

```json
{
  "station": "Rayan FM",
  "online": true,
  "currentSong": "Reported broadcast title",
  "currentListeners": null,
  "bitrateKbps": 128,
  "format": "audio/aacp",
  "sampleRateHz": 44100,
  "coverArt": null,
  "trackHistory": ["Recent broadcast title"],
  "updatedAt": "2026-12-19T12:00:00.000Z",
  "stale": false,
  "historyUpdatedAt": "2026-12-19T12:00:00.000Z",
  "historyStale": false
}
```

The statistics reader shares its cache and in-flight refresh with the existing status/admin reader. Metadata requests use a 15-second freshness window, while existing summary reads retain 30 seconds. Statistics come only from the fixed public SHOUTcast endpoint. Artwork/history come from `https://broadcast.shoutstream.co.uk/json/stream/8078`, cached for 60 seconds and capped at ten titles (the provider currently returns five). Missing optional fields remain `null`; history failure produces an empty list or a marked earlier snapshot without hiding healthy current statistics. Artwork is restricted to HTTPS on the provider host and is returned only when the supplemental title matches the current statistics title.

Both readers bound response size and provider timeouts, reject redirects, omit credentials, and retain successful snapshots for at most two minutes. They cache normalized data only, excluding provider cookies and arbitrary fields. The Worker applies listener visibility on every response after shared caching, so hidden counts never enter the public metadata response. Existing status/admin contracts remain unchanged. Cloudflare's Cache API is local to each data center; these caches consolidate nearby requests rather than guaranteeing one global upstream request. [Cloudflare Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/).

The route uses the existing CMS Worker and `/api/radio*` routing. Release the CMS Worker to enable technical metadata and recent history. The GitHub Pages workflow uses the guarded CMS release when its Cloudflare token is configured and always checks the full metadata contract and CORS for both website origins before publishing. CI sets `RADIO_METADATA_CHECK_ORIGIN` to the existing public-content Worker: its fixed GET-only `/api/radio/metadata` route calls `CMS_SERVICE`, forwards only an allowed website Origin and fixed Accept header, verifies upstream CORS, and bounds metadata to 64 KiB. This build transport does not change the browser API URL or zone bot-protection settings. Without a configured check origin, `npm run radio:metadata:check` checks the browser-facing endpoint directly. Without the deployment token, release CMS locally with `npm run cms:deploy` after reviewing/applying pending migrations. The CMS guard checks the actual audience table and columns as well as the migration history.

During rollout, the Live card can fall back from a missing canonical metadata route (404/501 or a network/CORS fetch failure) to the same origin's existing public `/api/radio/status`. It validates that public response, retains listener visibility and timestamps, and leaves unavailable technical fields and history empty. This fallback does not satisfy the deployment metadata check. It never reads raw provider counts in the browser. Noncanonical URLs, explicit access failures, invalid payloads and cancellation do not use the fallback. This upgrade does not change provider settings or restart broadcasting.

## Three months of listener history

Migration `0012_radio_listener_history.sql` adds a dedicated table of raw current and reported peak listener observations. The CMS's existing 15-minute scheduled job captures readings even when the dashboard is closed. Fresh protected live-report reads can also fill the current observation bucket. Each 15-minute bucket keeps one measurement tied to the provider's actual observation time; stale or failed responses do not create new measurements. Retention cleanup removes readings older than 90 days even during a provider outage. No listener addresses, devices, user agents or credentials are stored in this table.

The CMS graph offers day, week, month and 90-day ranges. Day/week ranges use 15-minute buckets; month/90-day ranges use hourly buckets with the rounded average current count and highest reported peak. Missing buckets stay blank rather than becoming zero or being joined across an outage. The peak series is the peak reported by SHOUTcast, which can outlive an individual graph range. Collection begins with deployment; the graph does not invent readings for earlier dates.

Apply the additive migration before publishing the updated CMS Worker and assets, then confirm that the scheduled job writes a fresh raw measurement and the history endpoint remains protected. Existing public count visibility continues to use the saved manager setting. The separate website formats the public audience estimates described above.

## Broadcast schedule in the CMS

**Live radio → Broadcast schedule** reads the station's live MediaCP calendar, independently of listener reporting. The official **Widgets & Links → Upcoming Schedule** widget identifies the public event feed at `https://broadcast.shoutstream.co.uk/controller/Event/332/upcomingEvents`. It accepts anonymous HTTPS GETs; no MediaCP account session, customer API key or SHOUTcast credential is sent. The CMS proxies only this fixed service's event feed through its authenticated schedule endpoint rather than embedding the vendor widget or loading vendor scripts into the admin page. The CMS CSP remains unchanged.

Select a day, move to the previous/next day, return to Today, or refresh the schedule. Times are explicitly displayed in **Asia/Damascus**, including the correct calendar date around UTC midnight. The provider limits requests to approximately seven days ahead; the CMS supports complete days through six days after the station's current date and limits earlier browsing to 31 days. This is a calendar view, not a history of what was actually broadcast.

The provider can return occurrences outside the requested dates. The connector validates and filters events by absolute overlap with the selected Syria day, removes duplicate occurrences and returns only normalized titles, times and event types. Original **BACKUP** and provisional labels remain visible; a calendar title does not establish that matching program or advertising audio has been assigned. Empty successful days show no scheduled entries, while provider failures remain unavailable or clearly marked as a retained earlier observation.

Schedule reads have a bounded deadline, response size and event count. Normalized observations are cached for one minute, with retained observations limited to two minutes after a failed refresh. The browser refreshes only while the schedule view is active and visible, aborts obsolete requests and keeps a failed date change from showing a different day's entries. No calendar creation, editing, playlist assignment, provider setting change or broadcast control is included.

### Schedule deployment and live verification — December 3, 2026

CMS Worker version `11b234c3-3105-4f7e-a4bf-9da3b8c311c8` deploys the read-only schedule section below the stream summary and above listener breakdowns. All 277 backend tests and 287 admin UI tests passed, along with full type checks, repository lint, explicit schedule-backend lint, the CMS production build and Worker dry run. An independent review found no blocker in authentication, query bounds, timezone conversion, provider filtering, stale handling or escaped event titles.

At approximately 04:21 UTC on December 4 (December 3 in America/Denver), the authenticated live CMS showed the December 5 schedule with all 21 entries, correctly starting at 00:00 and ending at 24:00 in Syria time. Previous-day navigation changed the displayed date and entries from December 6 to December 5. Manual refresh returned a new successful observation timestamp. Browser visual review confirmed the date controls and readable table layout. Existing listener reporting remained connected, with real country markers visible below the new schedule. No provider schedule entries or broadcast settings were changed.

## Countries, listening platforms and devices

MediaCP's documented current-connection endpoint for this station is `https://broadcast.shoutstream.co.uk:2020/api/332/media-service/connections?page=1`. It requires the customer API key in an `Authorization: Bearer` header. Its paginated records include `country_code`, `country_name`, `agent`, `hostname` and connection time. The Worker reads all required pages within strict limits, counts countries and classified clients, then discards individual records. It does not send listener addresses to another geolocation service. [MediaCP API reference](https://documenter.getpostman.com/view/16215345/UUxukAZM), [API authentication](https://www.mediacp.net/doc/admin-user-manual/api/).

Country names come from validated ISO country codes. MediaCP supplies its own country codes. Direct SHOUTcast reporting estimates countries by looking up numeric connection addresses in a bundled offline DB-IP Lite country database; no listener address is sent to a geolocation or DNS service. Country estimates identify the connection's apparent country, and proxies or relays can obscure the listener's actual location. The report includes the database date and DB-IP attribution. Invalid/private addresses and hostnames without a numeric address remain unknown. Listening apps and players are identified only when the supplied client string names them. A browser can be reported as a browser, but generic browser traffic cannot prove that the listener came through the Rayan website, TuneIn or Radio Garden. Device types are classified separately from identifiable operating-system or device markers. Unidentified countries, platforms and devices retain explicit unknown counts. These readings count current stream **connections**, not unique people.

The bundled world map uses country-level symbols and a matching sortable country list. It does not plot individual people or fetch third-party map tiles. Missing provider access shows a connection-required state, not guessed geography or zero audience. A valid empty provider response is a real zero-connection reading. The existing SHOUTcast summary loads independently of this connection.

The private listener response includes `availability`, a fixed `reason`, `source` (`mediacp` or `shoutcast`), `updatedAt`, `stale`, `totalListeners`, `countries`, `platforms`, `devices`, and unknown counts for each dimension. SHOUTcast reports also include `countrySource: "dbip-lite"` and `countryDatabaseDate`. MediaCP pagination must be consistent and complete before a new snapshot is accepted; the SHOUTcast endpoint returns a complete listener array. Requests are bounded to 1,000 connection records, bounded response bodies and a deadline. Only normalized aggregates enter the short-lived in-memory cache. No listener records, IP addresses or individual user-agent strings are persisted in D1 or exposed publicly.

### Connect SHOUTcast directly in the CMS

1. Open **Unified Analytics → Live radio** in the [CMS](https://admin.rayanfm.net/#/analytics/radio) as the approved Google manager.
2. Enter the existing **SHOUTcast broadcaster password** from the ordinary **Password** field in MediaCP service `332` → **Configure → General**, then select **Validate and connect**. The **Admin Password** is not required by this setup. The broadcaster password is separate from the CMS Google login and MediaCP account login. SHOUTcast's technical web-auth username remains `admin`; that username does not select the credential's privileges. The server accepts the connection only after a valid listener response and local country lookup are available.
3. The map and tables refresh after a successful connection. The password field is cleared and the saved value cannot be retrieved through the CMS. **Disconnect** removes only the CMS's encrypted credential; it does not change the provider password or interrupt broadcasting.

The broadcaster password can also authorize broadcasting audio at the provider; it is not a dedicated read-only credential. This CMS uses it only for fixed read-only listener requests and never invokes stream/source controls or modifies server settings. The form is protected by existing Google-only Access authentication, same-origin checks, CSRF and write limits. An optional `SHOUTCAST_SOURCE_PASSWORD` Worker secret can supply the same connection outside the form. Environment-managed credentials cannot be overwritten or removed through the CMS; an existing `MEDIACP_API_KEY` takes precedence.

The connector first requests the listener-only JSON array at `http://broadcast.shoutstream.co.uk:8078/admin.cgi?sid=1&mode=viewjson&page=3`. If that specific page rejects authentication, it makes one request with the same broadcaster credential to the fixed full-summary URL `http://broadcast.shoutstream.co.uk:8078/admin.cgi?sid=1&mode=viewjson`. This compatibility path requires an explicit top-level `listeners` array. Credentials use the Authorization header, never the URL. Redirects are rejected. Summary fields, source addresses and song history are discarded, and a missing array never becomes a fabricated zero. Both requests share the same deadline and validation bounds. The [official DNAS changelog](https://yp.shoutcast.com/v/2_6_1) documents source-password access to `viewjson`/`viewxml`; the station's own configuration help also says the broadcaster password can view connected users.

### Offline country data

The CMS bundles the December 1, 2026 [DB-IP Lite country database](https://db-ip.com/db/download/ip-to-country-lite), distributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Its reduced accuracy is why the UI describes countries as estimates and shows **IP Geolocation by DB-IP** attribution. The binary asset contains public IP ranges and country codes only, never station listener data. Its 8,401,194 bytes are below the static-asset file limit. A source manifest records the official download, vendor checksums, SHA-256 hashes, release date, license and conversion.

Normal CMS builds copy the checked-in asset from `admin/public/radio-geo` without downloading anything. To reproduce the pinned edition, download the official compressed CSV referenced by the manifest and run:

```sh
npm run cms:radio:geo:build -- --source /path/dbip-country-lite-2026-12.csv.gz
```

The builder verifies the pinned compressed/source checksums, row count, address ordering and non-overlap before generating the binary. Refreshing to a later monthly edition requires updating the builder's pinned edition/checksums and runtime asset reference, rebuilding the artifact, reviewing provenance and rerunning the radio/CMS checks. The Worker verifies its bundled data against the pinned digest, caches that immutable database only and performs binary searches. Private/special-purpose addresses and invalid inputs remain unknown. There is no per-listener network lookup or stored address history.

### Connect using the MediaCP customer API

1. Open the station's [Shoutstream/MediaCP control panel](https://broadcast.shoutstream.co.uk:2020). Check whether the account has an **API Key** section. Customer API access may need to be enabled by Shoutstream; it is not enabled by default. [MediaCP API access instructions](https://www.mediacp.net/portal/index.php/knowledgebase/170/Enable-API-Access.html).
2. Store the customer key as the **CMS Worker's secret**, never in chat, a `VITE_` setting or source control:

   ```sh
   npx wrangler secret put MEDIACP_API_KEY --config deployment/cms/wrangler.jsonc
   ```

   Wrangler requests the value interactively. The key is used only for fixed read-only GETs to station service `332`; no provider configuration or stream controls are invoked.
3. Refresh **Live radio**. The listener panel refreshes once per minute while visible. Without a key, the endpoint returns `availability: "not_configured"` and `reason: "api_key_required"`. A rejected key or unavailable provider remains an explicit failure, while existing summary statistics remain independent.

## Freshness and failures

The connector validates JSON, numeric ranges and text, bounds the body to 16 KiB, refuses redirects and enforces a four-second upstream deadline. Workers-compatible `redirect: 'manual'` returns redirect responses for rejection; Workers does not implement the standard `error` mode. A valid offline flag and zero listeners remain real values; missing optional fields remain null. An empty song title remains unavailable rather than being replaced with a guessed song. [Cloudflare Request options](https://developers.cloudflare.com/workers/runtime-apis/request/).

Successful normalized snapshots are fresh for 30 seconds. In-flight requests are coalesced within the Worker instance, with best-effort shared Cache API storage at the serving location. Cloudflare documents that Cache API storage is local to a data center and may be unavailable when Access fronts a Worker, so an in-memory fallback is retained. [Cloudflare Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/).

If a refresh fails, an observation younger than two minutes may be returned with `stale: true` and its original timestamp. Older observations produce HTTP 502 `radio_unavailable`. The public player hides stale counts; the CMS clearly labels retained observations and failed refreshes. Clients poll only while visible; the CMS also pauses polling when its section is inactive.

The configured Worker compatibility date supports explicit outbound ports. The deployed API must still be checked because upstream hosting and proxy behavior can differ from a local request. HTTPS connections retain certificate validation; only the owner's approved fixed SHOUTcast listener reads use HTTP. [Cloudflare custom-port behavior](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#allow-specifying-a-custom-port-when-making-a-subrequest-with-the-fetch-api).

## Development and release

`npm run dev:cloudflare` includes the CMS Worker on port 8789. Vite forwards `/api/radio` there. The production player defaults to `https://admin.rayanfm.net`; `VITE_RADIO_API_BASE_URL` may select a public HTTPS API origin when building for another environment. This value is public configuration, never a credential.

Run the CMS integration/UI tests, public player tests, type checks and production builds before release. Deploy the CMS Worker before the website so the new player endpoint is ready. Verify the public response contains only the six allowed fields, accepts the website Origin, and never invents zero counts on failure. Verify the private endpoint redirects anonymous requests through Access and the approved manager can view the live snapshot. Recheck public staff and existing profile editing without changing real records.

Migration `0009_radio_connection.sql` stores only the encrypted SHOUTcast connection credential and connection audit metadata. Apply it before deploying the direct-connection form. There is no periodic listener history or listening-duration report. Countries, platforms and device types describe the current connection snapshot only; historical reporting requires a separate retention design.

## Production API verification — November 22, 2026

CMS Worker version `638a6c5e-01e1-498d-8fd5-5f2f6241018b` returned HTTP 200 with real online/listener data from the public radio endpoint. The response contained exactly the six public fields, accepted the station Origin without credentials, rejected an unrelated Origin and query overrides, and preserved the current four-member public staff feed. Anonymous detailed-radio requests redirected to the existing Cloudflare Access team domain. An isolated remote Worker check also reached the provider's statistics and JSON feeds successfully after correcting the redirect mode.

The current song field was genuinely empty at verification; the UI shows its waiting state. The provider station-title mismatch remains visible in the private radio view. Browser visual verification was unavailable; component, lifecycle, API, type, lint and production-build checks were used alongside the live HTTP checks.

## Listener geography and platforms release — November 22, 2026

CMS Worker version `862024c0-d37d-4be2-b202-0c0383ec54be` deploys the world map, country table, identified apps/players and device types. The map bundles public-domain Natural Earth land outlines and country label points; small territories without a label point remain in the table. Source: [Natural Earth terms](https://www.naturalearthdata.com/about/terms-of-use/) and the [Natural Earth vector data](https://github.com/nvkelso/natural-earth-vector/tree/master/geojson).

All 175 CMS integration tests, 164 CMS UI tests, full TypeScript checks, lint, the CMS build and Worker dry run passed. Live read-only checks confirmed the updated bundle, Access redirection on the private listener endpoint, HTTP 404 on its public alias, the existing six-field public radio response and the public staff feed. Browser visual verification remained unavailable.

The production Worker does **not** yet have `MEDIACP_API_KEY`; only secret names were inspected. Live countries, platforms and devices therefore require the provider connection before they can populate. No private provider listener records were fetched for this release, no sample listener counts were published, and no stream configuration or broadcast controls were changed.

## Listener map connection check — November 29, 2026

The production Worker's secret-name inventory still does not contain `MEDIACP_API_KEY`. This explains the CMS's **Connect private listener reporting** state: the listener connector returns `not_configured / api_key_required` before contacting MediaCP. The public stream summary can report current connections without supplying their countries; those totals cannot populate map markers.

The station's signed-in Shoutstream client area was reachable, but **Login to Control Panel** for the existing radio service returned **Invalid username or password!**. Existing login support ticket `252018` was still open. Provider access must be restored before the customer API key can be retrieved. No password reset, key generation, access expansion, support message or broadcast restart was performed.

Once access works, inspect **API Key** in MediaCP. If absent, ask Shoutstream to enable customer API access, which requires provider administrator access according to [MediaCP's instructions](https://www.mediacp.net/portal/index.php/knowledgebase/170/Enable-API-Access.html). Store the key interactively as the CMS Worker secret using the command above; never paste it into chat or commit it. Then verify the authenticated listener endpoint returns `availability: "available"`, a fresh timestamp and real connection aggregates, and refresh the CMS map. Valid connections with unknown country codes remain in the unknown count rather than receiving guessed locations.

Private listener refreshes now register their shared provider request with the owning Worker's `context.waitUntil`, matching the public summary connector. This protects an in-flight refresh used by another request when its first browser tab disconnects. It does not replace the missing provider credential.

CMS Worker version `1cc68efe-2115-46b7-89be-f583e13e2d45` deploys that retention fix. All 213 CMS integration tests, 220 CMS UI tests, lint, the CMS production build and Worker dry run passed. Post-deployment checks confirmed a fresh, online public summary with real listener totals, HTTP 200 for public staff, and Cloudflare Access redirection for anonymous private listener requests. Live geographic reporting remains unverified until provider access is restored. At the owner's request, further connection work is waiting for the reply to ticket `252018`.

## Listener map connection check — December 2, 2026

The production CMS Worker secret-name inventory was checked again: `MEDIACP_API_KEY` is still absent. The authenticated CMS displays **Connect private listener reporting**, while the public radio API returns HTTP 200 with a fresh online stream snapshot. All 17 targeted listener connector/route tests and 18 listener-map UI tests pass; redeploying the existing map cannot supply the missing provider connection.

Control-panel sign-in now works. The signed-in Rayan customer account at `/page/account` has **My Services** and **Account** navigation, but no **API Key** section or API-access control. The previous failed-login checkpoint no longer describes the current session. According to [MediaCP's customer API instructions](https://www.mediacp.net/portal/knowledgebase/170/Enable-API-Access.html), Shoutstream must enable customer API access before that section appears. No provider account settings, passwords, service configuration, broadcast controls or API grants were changed during this check.

For the MediaCP option, the next step is provider enablement for the existing Rayan customer/service `332`, then private installation of the customer key as `MEDIACP_API_KEY` on `rayan-fm-cms`. Verify a fresh `available` listener response and real country aggregates in the CMS after installation. No map-code change or production deployment was made for this diagnostic check.

The owner also supplied the SHOUTcast administration page on port `8078`. Its signed-in summary confirms DNAS `2.6.1.777` and stream `1`, with a separate read-only listener API at `/admin.cgi?sid=1&mode=viewjson&page=3` (XML: `mode=viewxml`). An unauthenticated HTTPS request to that exact JSON endpoint returned HTTP 401, confirming that it requires login. This uses SHOUTcast administrative authentication, not a MediaCP customer key. The [vendor documentation bundle](https://download.nullsoft.com/shoutcast/tools/sc_serv2_linux_x64-latest.tar.gz) documents listener host/user-agent and connection fields but no countries; the [2.6.1 changelog](https://yp.shoutcast.com/v/2_6_1) confirms JSON/XML support. The direct connector validates the actual listener response before accepting a saved credential. Do not infer listener countries from the CMS manager's location or send listener addresses to an external geolocation service.

## Direct SHOUTcast connection release — December 2, 2026

CMS Worker version `f53c4f15-87ad-4d6d-ba43-057f8d569d37` deploys the protected connection form, the fixed HTTPS SHOUTcast listener adapter and the offline country database. Migration `0009_radio_connection.sql` applied successfully to the existing CMS database. The existing Google-only Access boundary, public radio response, CMS integrations and stream configuration remain intact.

All 239 CMS backend tests, 253 CMS UI tests, full type checks, repository lint, explicit radio/Geo/build-script lint, the CMS production build and Worker dry run passed. An independent code review found no blocking authentication, CSRF, credential-storage or listener-data disclosure issue. Live checks confirmed the new connection UI and DB-IP attribution, fresh online radio status with exactly the six public fields, station-origin CORS and Access redirection for anonymous connection requests. The full live country artifact returned HTTP 200 and matched SHA-256 `797a5f46b1cc4ff79c6bf7f97c0ebc0efd4207b259b6391d228861e76861c3fa` in two completed transfers.

The initial release had no saved SHOUTcast credential. Its form copy requested the Admin Password; the broadcaster-password update removes that requirement and uses the ordinary **Password** field instead. At that release, private provider authentication and country aggregates remained unverified and the approved MediaCP API-enablement request had not yet been submitted. The later live validation and support-request outcome are recorded below.

### Broadcaster-password update — December 2, 2026

CMS Worker version `f5d6bede-712c-410c-8110-9cc7d50bc310` deploys the broadcaster-password form and the fixed full-summary compatibility read. The active environment option is `SHOUTCAST_SOURCE_PASSWORD`; the former admin-password environment option is no longer used. Existing encrypted D1 credentials retain their original encryption AAD for compatibility; that internal label does not select the password's server privileges.

All 55 focused radio/backend/Geo tests and 13 connection-form tests passed, along with targeted lint, the CMS production build, Worker dry run and whitespace checks. Live HTTP checks confirmed the new broadcaster-password field and ordinary-Password instructions, with the old administrator-password field absent. The no-password full-summary request also returned HTTP 401, so authenticated provider access remains necessary. The manager can use the ordinary broadcaster **Password** privately in the CMS; the **Admin Password** is not requested or retrieved by this setup. Actual source-password acceptance and live map countries remain pending that connection.

### Live validation and provider request — December 2, 2026

CMS Worker version `230ffa7e-fb96-4491-98cb-9c9afad4bd11` adds bounded diagnostic events for connection validation. They contain fixed stage names, numeric upstream status and allowlisted error classifications only; they exclude credentials, request headers, response bodies, addresses and raw exception messages. All 33 focused backend tests, targeted lint and Worker dry run passed before deployment.

With the owner's explicit approval, the ordinary broadcaster password was retrieved privately from service `332` and submitted to the protected CMS connection form. Validation failed: the Worker received upstream HTTP 520 and returned `502 / radio_connection_unavailable`. A separate browser test using that same credential against the fixed HTTPS listener-only JSON, full JSON and full XML endpoints produced `ERR_EMPTY_RESPONSE`. These results do not establish that the provider accepted the credential. The active `/stream` mount's settings expose no separate password field. No Admin Password was retrieved, no credential was saved in D1, and no provider setting, password or broadcast state was changed.

The approved API-access request was posted once in existing support ticket **252018** and verified as a new Rayan FM reply at **23:44 UTC on December 2, 2026**:

> Please enable customer API access for Rayan FM 90.2, service 332, so our CMS can read current listener countries, apps and devices. Prefer read-only access if supported. Please do not restart the stream or change broadcast settings.

The live map remains waiting for an authorized provider snapshot. After Shoutstream enables customer API access or confirms a working broadcaster-authenticated listener endpoint, install the authorized credential privately, then verify `availability: "available"`, a fresh snapshot, country totals including unknown locations, and real map markers. Do not report the map as active from public listener totals alone. Provider ticket capability links and credentials must not be copied into the repository or chat.

### Reporting recheck — December 3, 2026

At approximately 02:36 UTC on December 4 (December 3 in America/Denver), the authenticated connection-status endpoint returned `canConnect: true`, `connected: false`, with no configured source. This confirms that the CMS can read its connection storage and is ready to encrypt a validated credential. The production secret-name inventory contains `CMS_OAUTH_ENCRYPTION_KEY`, but neither `MEDIACP_API_KEY` nor `SHOUTCAST_SOURCE_PASSWORD`. The signed-in MediaCP customer account still has no API Key section.

One validation attempt with the existing ordinary broadcaster password returned upstream HTTP 520 at `listener_response`, followed by `radio_connection_unavailable`. A separate, isolated browser authentication test against the fixed no-page JSON summary endpoint also returned `ERR_EMPTY_RESPONSE`. Neither result proves credential rejection, and no validated credential was saved. No provider configuration or broadcast controls were changed. The existing API-access request remains in ticket **252018**; this recheck did not send another support message.

The CMS connection warning now identifies the unavailable SHOUTcast reporting endpoint and points to provider repair or customer API enablement. The form also distinguishes the MediaCP account sign-in password from the service's broadcaster password. These messages do not activate private reporting: countries, apps and devices still require a working authorized provider response.

CMS Worker version `72e00f73-93d5-4a9d-866c-e2b704a8deef` deploys that guidance. All 36 connection/listener UI tests, the admin TypeScript check, targeted lint, the CMS production build and Worker dry run passed. The live JavaScript bundle contains both updated messages.

### HTTP administration finding — December 3, 2026

The owner subsequently supplied `http://broadcast.shoutstream.co.uk:8078/admin.cgi`. Their existing browser session displayed a valid full JSON summary with a `listeners` array through the HTTP administration endpoint. This demonstrates that reporting is available over HTTP; the preceding validation failures describe the HTTPS path. The browser session's cached credential and privilege level were not inspected, so this does not establish acceptance of the ordinary broadcaster password by that route.

MediaCP documents a [known SHOUTcast 2 administration HTTPS limitation](https://www.mediacp.net/doc/other/shoutcast-2-admin-guide/) and explains that its default SSL proxy serves the audio stream rather than the SHOUTcast server webpage. Its [access troubleshooting article](https://www.mediacp.net/portal/index.php/knowledgebase/145/Cannot-Access-Shoutcast-Admin-Page.html) describes the same issue. Therefore a working HTTPS stream or public statistics feed does not establish working authenticated HTTPS administration.

The owner explicitly chose **Keep HTTPS** after reviewing that switching to HTTP would transmit the Basic-auth broadcaster credential and returned listener connection data without transport encryption. The CMS's fixed reporting URLs remain HTTPS. No HTTP credential request or CMS transport change was made during this inspection. The secure alternatives remain a provider-enabled MediaCP customer API key or a provider-supported HTTPS reporting endpoint. Do not delete HSTS state, disable certificate checks, or weaken the CMS CSP to make the report work.

### Approved HTTP connection and working live map — December 3, 2026

The owner subsequently changed the transport decision explicitly: use the station's HTTP administration endpoint and connect live map reporting with the supplied existing SHOUTcast credential. CMS Worker version `e02d566f-8970-4518-aebd-020a85354ebf` deploys HTTP for the two fixed listener GET endpoints. The original v1 encryption AAD is retained verbatim, so previously encrypted CMS credentials remain compatible. Redirect rejection, header-only credentials, bounded reads, same-origin/CSRF checks, private aggregates and encrypted storage remain intact. The staff view identifies HTTP transit clearly; the browser-to-CMS connection and public audio remain HTTPS.

At approximately 02:54 UTC on December 4 (December 3 in America/Denver), the authenticated CMS displayed **SHOUTcast connected** with a saved connection timestamp and a fresh listener report. The observed snapshot had nine current connections: six mapped across five countries and three with unknown geography. Country markers and table rows rendered, and selecting a marker displayed its matching count and percentage. Reloading the CMS retained the connected state and populated map, confirming that reporting uses the saved connection rather than the pasted example JSON. Unknown proxy/private-address locations remain unknown rather than being assigned a guessed country.

All 262 CMS backend tests, 270 CMS UI tests, the admin TypeScript check, targeted lint, the CMS build and Worker dry run passed. An independent review found no blocker in the pinned transport change or original-AAD compatibility. No provider configuration or broadcast controls were changed.
