# Live radio status and CMS reporting

The existing CMS Worker reads aggregate statistics from the station's SHOUTcast service. The public player displays listener count and broadcast status; **Unified Analytics → Live radio** adds the available peak, unique-listener, capacity, bitrate and uptime figures for the approved manager. These are current server observations, not historical audience reports.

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

The public website remains on GitHub Pages and calls the existing Cloudflare origin, as the staff feed does. GitHub Pages cannot execute a new `/api/radio/status` route on `rayanfm.net`; a same-origin URL would require separate routing/DNS work. No public-domain routing change is needed for this integration.

Both endpoints accept GET without query parameters. Public preflight permits GET and Accept from the configured website origins; credentials are omitted. The private endpoint requires same-origin access and returns `Cache-Control: private, no-store`. Unknown query parameters cannot change the upstream URL, port or stream ID. Staff, media, website analytics and Google login retain their existing boundaries.

Only the fixed public SHOUTcast summary is fetched. No administrator credentials, AuthHash, listener addresses, source addresses, raw upstream bodies or provider response headers are forwarded. No Google OAuth credential is needed for these public aggregate statistics.

## Freshness and failures

The connector validates JSON, numeric ranges and text, bounds the body to 16 KiB, refuses redirects and enforces a four-second upstream deadline. Workers-compatible `redirect: 'manual'` returns redirect responses for rejection; Workers does not implement the standard `error` mode. A valid offline flag and zero listeners remain real values; missing optional fields remain null. An empty song title remains unavailable rather than being replaced with a guessed song. [Cloudflare Request options](https://developers.cloudflare.com/workers/runtime-apis/request/).

Successful normalized snapshots are fresh for 30 seconds. In-flight requests are coalesced within the Worker instance, with best-effort shared Cache API storage at the serving location. Cloudflare documents that Cache API storage is local to a data center and may be unavailable when Access fronts a Worker, so an in-memory fallback is retained. [Cloudflare Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/).

If a refresh fails, an observation younger than two minutes may be returned with `stale: true` and its original timestamp. Older observations produce HTTP 502 `radio_unavailable`. The public player hides stale counts; the CMS clearly labels retained observations and failed refreshes. Clients poll only while visible; the CMS also pauses polling when its section is inactive.

The configured Worker compatibility date supports explicit outbound ports. The deployed API must still be checked because upstream hosting and proxy behavior can differ from a local request. Certificate validation remains enabled. [Cloudflare custom-port behavior](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#allow-specifying-a-custom-port-when-making-a-subrequest-with-the-fetch-api).

## Development and release

`npm run dev:cloudflare` includes the CMS Worker on port 8789. Vite forwards `/api/radio` there. The production player defaults to `https://admin.rayanfm.net`; `VITE_RADIO_API_BASE_URL` may select a public HTTPS API origin when building for another environment. This value is public configuration, never a credential.

Run the CMS integration/UI tests, public player tests, type checks and production builds before release. Deploy the CMS Worker before the website so the new player endpoint is ready. Verify the public response contains only the six allowed fields, accepts the website Origin, and never invents zero counts on failure. Verify the private endpoint redirects anonymous requests through Access and the approved manager can view the live snapshot. Recheck public staff and existing profile editing without changing real records.

No D1 migration, periodic listener snapshots, country report or listening-duration history is included. Those require a separate reporting and retention design.

## Production API verification — November 22, 2026

CMS Worker version `638a6c5e-01e1-498d-8fd5-5f2f6241018b` returned HTTP 200 with real online/listener data from the public radio endpoint. The response contained exactly the six public fields, accepted the station Origin without credentials, rejected an unrelated Origin and query overrides, and preserved the current four-member public staff feed. Anonymous detailed-radio requests redirected to the existing Cloudflare Access team domain. An isolated remote Worker check also reached the provider's statistics and JSON feeds successfully after correcting the redirect mode.

The current song field was genuinely empty at verification; the UI shows its waiting state. The provider station-title mismatch remains visible in the private radio view. Browser visual verification was unavailable; component, lifecycle, API, type, lint and production-build checks were used alongside the live HTTP checks.
