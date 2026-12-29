# Website analytics and Google tools in the CMS

**Unified Analytics → Website** at `https://admin.rayanfm.net` reads aggregated website reports from Google Analytics. Reports and credentials are not stored in D1. The existing Google Tag Manager installation supplies website measurement; the owner tools card adds no tracking tag or measurement destination.

## Quick guide for the station owner

1. Open **Unified Analytics → Website**. Choose 7, 28, or 90 completed days. A successful report and its original retrieval time show that this CMS received data from Google; a setup error or an empty loading state does not establish a working connection. A valid report can contain zero activity.
2. Use **Your Google tools → Open the station’s Google Analytics** to open [property 565274094](https://analytics.google.com/analytics/web/#/p565274094) with the owner’s Google account. If Google shows data but the CMS cannot load it, ask the site maintainer to check the reporting account’s access using the technical instructions below. Do not paste credentials into the website.
3. Use **Open Search Console to check ownership** to open [the station’s URL property](https://search.google.com/search-console?resource_id=https%3A%2F%2Frayanfm.net%2F). Check ownership, sitemap processing, and indexing in Google. The owner tools card opens Search Console; it does not verify account ownership or import search reports. The repository’s Google verification file and historical sitemap receipts do not prove current account access or indexing.
4. Treat approvals separately. Analytics reporting access, Search Console ownership, advertising approval, and Meta app review have separate requirements and status. “Pending review” in Meta remains a Meta approval step. It does not describe the status of the website’s Google reports.

Visitors estimate how many people use the website; one person can appear on multiple devices. Visits (sessions) group interactions during a visit, and one visitor can make several visits. Page views include repeat views. Search clicks and impressions belong to Google Search: an impression is an appearance in search results, while a search click opens a result. These figures answer different questions and should not be combined into a single visitor count.

Reports cover completed days and Google can continue processing recent activity for 24–48 hours. Refreshing the CMS asks for another available report; it does not speed up Google’s processing. Setup links and the owner checklist appear only for `rayanfm90.2@gmail.com`; existing website-report read permissions remain unchanged.

## Existing measurement and connection status

The public HTML loads Tag Manager container `GTM-K5H322X8`. The repository documents three connected Google Analytics measurement destinations: `G-69MK5NGS6G`, `G-YMHJ4Z1JGB`, and `G-BYEVHE4ZSG`. These are **measurement IDs**, not the numeric property ID required by the reporting API. [Google property-ID reference](https://developers.google.com/analytics/devguides/reporting/data/v1/property-id).

An authorized Google Analytics UI review on November 21, 2026 confirmed this Phase 1 website target:

| Identifier | Confirmed value |
| --- | --- |
| Analytics account | `416982326` |
| GA4 property | `565274094` |
| Website stream name | `HomePage` |
| Website address | `https://rayanfm.net` |
| Numeric web stream ID | `16381416016` |
| Website measurement ID | `G-69MK5NGS6G` |
| Data-flow status at review | Active data flow within the preceding 48 hours |

This property also contains web streams named `Youtube` and `Facebook`. Those are GA4 web-stream labels, not actual YouTube or Facebook platform analytics integrations. Phase 1 must isolate the `HomePage` stream in every report rather than merge those streams or treat property-wide totals as website-only results. No changes to the other streams are part of this work.

[Existing measurement documentation](ANALYTICS.md) describes automatic page/history views, standard scrolling, outbound clicks, downloads, form interactions, and supported video activity configured through the Google tag. `src/services/analytics/analytics.ts` also sends production-only `rayan_content_scroll` at 90% visible content depth once per page visit. Its payload contains percentage, page title, language, and a page URL without query strings or fragments. This custom event does not contain inquiry-form field values. New player/contact events are not required for this reporting connection.

The November 22, 2026 setup record states that the Analytics Data API was enabled in project `rayan-fm-contact` and `rayan-fm-analytics-reader@rayan-fm-contact.iam.gserviceaccount.com` received Viewer access to property `565274094` with no Google Cloud project roles. The owner generated its JSON key, which was loaded privately into the existing CMS Worker's encrypted `GA4_SERVICE_ACCOUNT_JSON` secret. This is a historical setup record; current authorization requires a successful current report. Credential contents are not part of this repository or runbook.

## Owner setup in Google

1. In Google Analytics account `416982326`, select property `565274094` and confirm its reporting time zone under **Admin → Property details/settings**. Use the confirmed `HomePage` website stream `16381416016`, associated with `https://rayanfm.net` and measurement ID `G-69MK5NGS6G`. A Google Cloud project ID, a property ID, a numeric web stream ID, a `G-…` measurement ID, and the `GTM-…` container ID are different identifiers. [Property IDs](https://developers.google.com/analytics/devguides/reporting/data/v1/property-id).
2. Select the intended Google Cloud project and enable **Google Analytics Data API** (`analyticsdata.googleapis.com`). The Analytics Admin API is not needed merely to read these reports. [Data API quickstart](https://developers.google.com/analytics/devguides/reporting/data/v1/quickstart).
3. Create or select a dedicated service account, for example `rayan-fm-analytics-reader`. In the selected property's **Property access management**, grant its `…@….iam.gserviceaccount.com` email **Viewer** access to that property. The human configuring this needs permission to manage property access; the reporting identity does not need the property's Editor or Administrator role. [Google Analytics roles](https://support.google.com/analytics/answer/9305587?hl=en).
4. Authorize the Worker to request only `https://www.googleapis.com/auth/analytics.readonly`. The property role and OAuth scope are both needed; neither the manager's Google login nor a Google API key alone grants this service account access to private reports. No domain-wide delegation or Gmail/Contacts authorization is part of this integration. [Report authorization scopes](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport), [server-to-server OAuth](https://developers.google.com/identity/protocols/oauth2/service-account).
5. Supply credentials using the organization's approved method. If a JSON private key is permitted, the owner loads the complete service-account JSON directly into the CMS Worker secret below. If key creation is prohibited, stop at that credential step and arrange an approved keyless identity mechanism; do not bypass the organization's policy. [Service-account key management](https://cloud.google.com/iam/docs/best-practices-for-managing-service-account-keys).

## Cloudflare configuration and credential handoff

Use the existing CMS Worker configuration, `deployment/cms/wrangler.jsonc`:

| Setting | Storage | Value |
| --- | --- | --- |
| `GA4_PROPERTY_ID` | Server-side Worker variable | `565274094`, stored as a string |
| `GA4_WEB_STREAM_ID` | Required server-side Worker variable | `16381416016`, stored as a string |
| `GA4_SERVICE_ACCOUNT_JSON` | Encrypted Worker secret | Complete approved service-account JSON |
| `CMS_ADMIN_EMAIL` | Existing Worker variable | Existing approved manager account |
| `CMS_ACCESS_TEAM_DOMAIN` / `CMS_ACCESS_AUD` | Existing Worker variables | Existing Access issuer and application audience |

The owner can use Cloudflare's encrypted secret field or Wrangler's private input prompt:

```sh
npx wrangler secret put GA4_SERVICE_ACCOUNT_JSON --config deployment/cms/wrangler.jsonc
```

Supply the secret through the prompt or stdin from an approved owner-private source. Never put the JSON or private key in a command argument, chat message, Git commit, screenshot, `VITE_` variable, public assets, API response, or logs. The setup handoff only needs confirmation that the property and web stream IDs were set and the secret was loaded, plus the non-secret service-account email so property access can be checked. Rotate through the same private channel and revoke superseded keys once replacement access is verified. [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

CMS login and Google reporting authorization are distinct: the existing Access JWT establishes who may view the CMS; the service account establishes which Analytics property the Worker may read. Reuse the existing CMS authorization checks on **every** request to:

```text
GET /api/admin/analytics/website?range=28d
```

Accepted ranges are `7d`, `28d`, and `90d`. This `/api/admin/…` path deliberately follows the deployed protected route; the supplied concept's `/api/analytics/…` path must not create an unprotected reporting endpoint. Public `/api/staff` and `/media/…` access remains unchanged. The request's query parameters cannot select a property, stream, arbitrary metrics, Google endpoints, credentials, or another administrator.

All GA4 requests require an exact dimension filter on `streamId` using the configured `GA4_WEB_STREAM_ID`. Apply it to the selected period's summaries, daily trends, and page/country/source/event tables. A hostname filter alone is not a replacement for this stream boundary. Missing or invalid stream configuration is a setup error; do not silently fall back to the whole property. [GA4 dimensions](https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema).

## Reporting periods and validation

Show completed calendar days in the **GA4 property's reporting time zone**, rather than the browser's zone or the Worker's UTC date. Relative dates are resolved by Google in that property zone and both endpoints are inclusive. Read the returned `metadata.timeZone` to label the report. [DateRange](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/DateRange), [response metadata](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/ResponseMetaData).

| Filter | Selected period |
| --- | --- |
| `7d` | `7daysAgo` through `yesterday` |
| `28d` | `28daysAgo` through `yesterday` |
| `90d` | `90daysAgo` through `yesterday` |

For example, when the property's current date is November 21, a seven-day report covers November 14–20. Date labels must continue to use that same property calendar across midnight and daylight-saving changes. Today is excluded because it is incomplete; yesterday's data can still change as Google processes it. Phase 1 displays the selected period rather than previous-period growth comparisons.

The summary uses `activeUsers`, `totalUsers`, `screenPageViews`, `sessions`, `newUsers`, `engagementRate`, and `averageSessionDuration`. Trends group by `date`; tables use `pagePath`, `country`, `sessionDefaultChannelGroup`, `sessionSourceMedium`, and `eventName` with their relevant metrics. Acquisition channel groups remain separate from the top 20 source/medium rows, so the dashboard can show individual search/social referrals when Google attributes them. Referring sessions measure visits to the website; they are not the social channel's own views, followers, or outbound clicks. GA4 user counts for a whole period are not the sum of daily distinct users. Engagement rate is a fraction presented as a percentage; average session duration is measured in seconds. [GA4 dimensions and metrics](https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema).

The eight reports cover summary, daily activity, pages, countries, acquisition channels, events, source/medium, and page languages. They use two parallel batches of five and three requests, preserving the Data API limit of at most five reports per batch. Batching reduces HTTP overhead, but each report still consumes quota; it does not make a batch free. [Batch reporting](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/batchRunReports).

## Private caching, quotas, and failures

Keep OAuth tokens and short-lived report caches in Worker memory. Reuse a token only within Google's returned `expires_in` lifetime, refreshing before expiry and coalescing concurrent token requests. A credential fingerprint, property identity, web stream ID, reporting range, and the property's current reporting day must distinguish relevant cache entries so a credential/property/stream change or midnight cannot reuse the wrong result. No D1 reporting table, report export, cron collection, or persistent snapshot is required. [Token lifetime](https://developers.google.com/identity/protocols/oauth2/service-account).

Authenticate before serving any cached response. Return `Cache-Control: private, no-store`; never place authenticated analytics responses in Cloudflare's shared/public cache. A short internal TTL and refresh cooldown limit repeated Google calls while a manual refresh requests updated data. Return capture/cache timestamps so the UI can identify the age of displayed results.

The Website dashboard reloads its displayed report after the server's 15-minute cache expires while the tab and Website section are visible, and checks again when returning. Automatic loads use the normal cache-aware endpoint; only the manual Refresh button forces a refresh. Hidden tabs do not poll. Leaving the Website section aborts pending reads and removes its timer, observer, and visibility listener; returning resumes the report check. Failed automatic attempts preserve the last successful report, retry no sooner than five minutes later, and respect any longer server cooldown; authentication failures require sign-in. Unmounting also releases these resources. The dashboard identifies completed-day reporting and explains Google's processing delay, which can take 24–48 hours. Refreshing the CMS does not accelerate Google's processing. [GA4 data freshness](https://support.google.com/analytics/answer/11198161).

Request `returnPropertyQuota` where useful, bound query sizes, coalesce identical in-flight reports, and limit concurrent upstream requests. Respect quota errors and use bounded retries/backoff for transient failures. Fixed numeric quotas are intentionally not repeated here because Google can revise them. [Data API quotas](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas).

Missing configuration, a revoked key, permission denial, quota exhaustion, and Google unavailability are connection/error states, not zero traffic. A successful empty report can show zero metrics and empty tables. If a previously loaded report remains visible after a refresh failure, label it with its original capture time. Preserve Google's thresholding/data-loss indicators when present rather than presenting incomplete tables as exact exhaustive totals. [Response metadata](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/ResponseMetaData).

## Acceptance checks

Before claiming a live connection:

- Confirm anonymous, invalid-token, expired-token, wrong-audience, and unapproved-account requests cannot obtain report data, including cached data.
- Verify malformed ranges fail without a Google request and missing credentials produce an actionable setup state without exposing provider bodies or secrets.
- Validate each selected 7-, 28-, and 90-day summary against the same period in the Google Analytics UI: property `565274094`, exact `HomePage` stream filter (`streamId = 16381416016`), property time zone, date boundaries, and metric definitions. Do not compare a completed-day historical report with Realtime or an unfiltered property overview.
- The earlier UI review observed a property-wide seven-day overview. Those values were unfiltered across streams and are not acceptance targets for this stream-filtered website dashboard. The date context and data may also change after that review.
- Test selected-period boundaries, missing report rows, empty datasets, timezone midnight, expired tokens, quota responses, and refresh races. Confirm no private reports, OAuth tokens, or keys enter browser bundles or D1.
- Recheck staff listing, optional portraits/descriptions, profile editing/deletion, and public staff/media access. Phase 1 reporting must not change these existing CMS features.

## Live connection verification — November 22, 2026

This historical verification predates the source/medium report and automatic dashboard updating added November 26, 2026. Those additions have local automated coverage; they require a CMS deployment and a signed-in production check before being described as live-verified.

The approved service account successfully returned all six stream-filtered reports for 7, 28 and 90 completed days. Google reported property time zone `Asia/Dubai`, with period end date November 21, 2026. The respective start dates were November 15, October 25 and August 24. All seven summary metrics and the daily/page/country/channel/event datasets returned valid responses.

The signed-in production CMS loaded the 28-day report with matching figures and populated the daily/page/country/channel/event views. This verified the production Worker secret and approved-manager API path. Audience figures were verified privately and are not fixed acceptance targets; future traffic and Google's processing can change them. A separate same-date, same-stream comparison against the GA4 UI remains part of the reporting reconciliation procedure above.
