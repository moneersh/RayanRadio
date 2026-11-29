# Live radio status and CMS reporting

The existing CMS Worker reads aggregate statistics from the station's SHOUTcast service. The public player displays listener count and broadcast status; **Unified Analytics → Live radio** adds peak, unique-listener, capacity, bitrate and uptime figures for the approved manager. A separate MediaCP connection supplies current listener countries, apps/players and device types, with a world map. These are current server observations, not historical audience reports.

## Confirmed provider service

On November 22, 2026, a signed-in Shoutstream review confirmed service `332`, publish name and port `8078`, under the Rayan FM account. Its **Widgets & Links** page supplies:

- Audio proxy: `https://broadcast.shoutstream.co.uk/stream/8078`
- Provider JSON feed: `https://broadcast.shoutstream.co.uk:2020/json/stream/8078`
- SHOUTcast service: `https://broadcast.shoutstream.co.uk:8078`

The proposed `https://broadcast.shoutstream.co.uk:8078/stats?sid=1&json=1` returned HTTP 200 JSON with normal TLS verification. The existing audio URL, provider JSON feed and statistics endpoint initially reported the station title **Dynamic Resonance Radio - Classic Rock**. The provider's embedded player is labeled **Rayan FM 90.2**, and the service URLs match the website configuration. The CMS uses the verified station name for its primary label and keeps raw upstream naming under collapsed provider diagnostics.

On November 22 the existing `/stream` mount's AutoDJ **Stream Name** was changed from blank to **Rayan FM**, saved successfully and verified after reopening the form. MediaCP displayed **Restart service to apply changes**. The active source was a direct Live DJ connection; its encoder must also supply the correct name when reconnecting. No broadcast restart or source disconnect was performed. [MediaCP stream-name guidance](https://www.mediacp.net/portal/knowledgebase/94/), [mount-point settings](https://www.mediacp.net/doc/audio-broadcaster-guide/mount-points/).

## API boundaries

| Endpoint | Access | Response |
| --- | --- | --- |
| `https://admin.rayanfm.net/api/radio/status` | Public, website CORS allowlist | Station branding, online status, current listeners, current song, observation timestamp and stale flag |
| `/api/admin/analytics/radio` | Existing Google-only Cloudflare Access and Worker JWT validation | The same observation plus available peak/unique/capacity, bitrate/uptime, directory status and provider-reported station title |
| `/api/admin/analytics/radio/listeners` | The same manager authentication, same-origin GET, private response | Current country, app/player and device aggregates, coverage counts and connection availability |

The public website remains on GitHub Pages and calls the existing Cloudflare origin, as the staff feed does. GitHub Pages cannot execute a new `/api/radio/status` route on `rayanfm.net`; a same-origin URL would require separate routing/DNS work. No public-domain routing change is needed for this integration.

Both endpoints accept GET without query parameters. Public preflight permits GET and Accept from the configured website origins; credentials are omitted. The private endpoint requires same-origin access and returns `Cache-Control: private, no-store`. Unknown query parameters cannot change the upstream URL, port or stream ID. Staff, media, website analytics and Google login retain their existing boundaries.

The public status connector fetches only the fixed public SHOUTcast summary. The separate protected listener connector uses a server-side customer API key to read MediaCP connection records, returning aggregates only. No administrator credentials, AuthHash, listener addresses, source addresses, raw user agents, raw upstream bodies or provider response headers are forwarded. No Google OAuth credential is needed for these stream statistics.

## Countries, listening platforms and devices

MediaCP's documented current-connection endpoint for this station is `https://broadcast.shoutstream.co.uk:2020/api/332/media-service/connections?page=1`. It requires the customer API key in an `Authorization: Bearer` header. Its paginated records include `country_code`, `country_name`, `agent`, `hostname` and connection time. The Worker reads all required pages within strict limits, counts countries and classified clients, then discards individual records. It does not send listener addresses to another geolocation service. [MediaCP API reference](https://documenter.getpostman.com/view/16215345/UUxukAZM), [API authentication](https://www.mediacp.net/doc/admin-user-manual/api/).

Country names come from validated ISO country codes. Listening apps and players are identified only when the supplied client string names them. A browser can be reported as a browser, but generic browser traffic cannot prove that the listener came through the Rayan website, TuneIn or Radio Garden. Device types are classified separately from identifiable operating-system or device markers. Unidentified countries, platforms and devices retain explicit unknown counts. These readings count current stream **connections**, not unique people; proxies and relays can obscure the actual client.

The bundled world map uses country-level symbols and a matching sortable country list. It does not plot individual people or fetch third-party map tiles. Missing provider access shows a connection-required state, not guessed geography or zero audience. A valid empty provider response is a real zero-connection reading. The existing SHOUTcast summary loads independently of this connection.

The private listener response includes `availability`, a fixed `reason`, `source: "mediacp"`, `updatedAt`, `stale`, `totalListeners`, `countries`, `platforms`, `devices`, and unknown counts for each dimension. Provider pagination must be consistent and complete before a new snapshot is accepted. Requests are bounded to 20 pages and 1,000 connection records, with bounded response bodies and a deadline. Only normalized aggregates enter the short-lived in-memory cache. No listener records, IP addresses or individual user-agent strings are persisted in D1 or exposed publicly.

### Enable the provider connection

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

The configured Worker compatibility date supports explicit outbound ports. The deployed API must still be checked because upstream hosting and proxy behavior can differ from a local request. Certificate validation remains enabled. [Cloudflare custom-port behavior](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#allow-specifying-a-custom-port-when-making-a-subrequest-with-the-fetch-api).

## Development and release

`npm run dev:cloudflare` includes the CMS Worker on port 8789. Vite forwards `/api/radio` there. The production player defaults to `https://admin.rayanfm.net`; `VITE_RADIO_API_BASE_URL` may select a public HTTPS API origin when building for another environment. This value is public configuration, never a credential.

Run the CMS integration/UI tests, public player tests, type checks and production builds before release. Deploy the CMS Worker before the website so the new player endpoint is ready. Verify the public response contains only the six allowed fields, accepts the website Origin, and never invents zero counts on failure. Verify the private endpoint redirects anonymous requests through Access and the approved manager can view the live snapshot. Recheck public staff and existing profile editing without changing real records.

No D1 migration, periodic listener history or listening-duration report is included. Countries, platforms and device types describe the current connection snapshot only; historical reporting requires a separate retention design.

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
