# Facebook analytics in the CMS

For everyday sign-in, financial visibility, connection steps, and Google reporting, start with the [owner quick start](OWNER_QUICK_START.md). This document covers the technical setup and dated verification records.

**Unified Analytics → Facebook** is a protected, read-only Page reporting module at `https://admin.rayanfm.net`. Its implementation is `server/cms/facebook-analytics.mjs`, with routes in `server/cms/worker.mjs`. Employee Profiles, GA4, YouTube, the public Programs catalog, and live radio retain their own credentials and behavior.

The separate [Facebook Comments and Listener Voices feature](FACEBOOK_COMMENTS.md) reuses the Page identity and token, with its own D1 tables, moderation and optional webhook permissions. Its comment access must be verified independently of the analytics connection.

## Financial access and the owner connection

The local implementation includes two saved financial visibility choices:

1. **Only rayanfm90.2@gmail.com can view financial information** (the default).
2. **Newsroom viewers can view it; only rayanfm90.2@gmail.com can manage settings**.

The owner selects the mode in **Unified Analytics → Facebook**. A newsroom viewer must separately receive **View Facebook analytics** (`newsroom.analytics.facebook.read`) through Roles and privileges; existing roles do not automatically gain this permission. It grants report reads only. The exact verified Google identity `rayanfm90.2@gmail.com` is the sole identity allowed to save the visibility choice, connect or disconnect Facebook, or open the owner connection controls. Financial fields are projected on the server according to the saved choice, including cached reports; hiding a card in the browser is not the access boundary. Membership, role permissions and financial visibility are rechecked for report responses. These settings do not change permissions inside Meta.

The owner connection uses Facebook Login for Business with one configured Facebook profile and the existing Rayan FM Page. Google CMS sign-in and Facebook asset authorization are separate checks. The server exchanges the authorization code, checks the pinned Facebook profile, verifies actual Page read grants and the selected Page token, and stores only an encrypted Page token in its dedicated table. The existing Page-token secret used by Facebook Comments is unchanged. Disconnecting analytics stores a disabled state so the old server token cannot silently resume analytics access.

### Production database checkpoint — December 29, 2026

The owner authorized applying migrations `0032_facebook_oauth.sql` and `0033_facebook_financial_access.sql`. Both were applied to the existing production CMS database and recorded in `d1_migrations`; all 33 migration records and the required columns in 38 release tables were verified. Financial visibility remains `owner_only`. [Deployment run 259](https://github.com/moneersh/RayanRadio/actions/runs/52631750957) was retried after this database correction.

At that checkpoint, the server still needed `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID`, and `META_OWNER_USER_ID` for the new browser connection. Only setting names and their presence were checked. The existing Page-token credential and GA4 reporting credential remained present. This database checkpoint does not establish live Meta authorization, earnings availability, or app-review approval.

### Setup for the owner connection

For another environment, apply `0032_facebook_oauth.sql` and `0033_facebook_financial_access.sql` to its CMS database before releasing the updated Worker. Production application is recorded above. Keep the existing `CMS_OAUTH_ENCRYPTION_KEY`; rotating it without reauthorization also affects existing encrypted connections. Configure the following server settings privately:

| Setting | Purpose |
| --- | --- |
| `META_APP_ID` | The verified Meta developer app |
| `META_APP_SECRET` | Its server secret, also used by optional existing Facebook webhooks |
| `META_LOGIN_CONFIG_ID` | The approved Facebook Login for Business configuration |
| `META_OWNER_USER_ID` | The single Facebook profile allowed to authorize the connection |
| `META_PAGE_ID` | Existing pinned Rayan FM Page ID `160133870515753` |
| `META_GRAPH_VERSION` | `v27.0` |
| `CMS_OAUTH_ENCRYPTION_KEY` | Existing base64url 32-byte encryption key |

Register the exact redirect URI `https://admin.rayanfm.net/api/admin/oauth/facebook/callback`. The Login for Business configuration must permit the selected Page and `pages_show_list`, `pages_read_engagement`, `read_insights`. Video Insights additionally requires `pages_manage_engagement`; despite that permission's name, this reporting implementation makes no engagement-management requests. A Page administrator is required for earnings. Configure the permitted read grant in Meta, then authorize using **Connect Facebook** in the owner session. A configured server or successful CMS sign-in alone does not prove the profile can read a specific metric. [Facebook Login for Business](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business), [Video Insights requirements](https://developers.facebook.com/docs/graph-api/reference/video/video_insights/).

### Video earnings and bank payouts

The video section discovers video IDs through paginated published-post attachments, verifies each video's Page ownership, and requests lifetime `total_video_views` and `total_video_ad_break_earnings` separately. Meta documents the latter in **U.S. cents**, which the server converts to USD by dividing by 100. Its label is **Estimated ad-break earnings (USD)**. It represents that supported advertising measure, not every monetization program, net profit, confirmed payout, or bank deposit. Missing or denied earnings remain unavailable, including when views are available. [Video Insights metric definitions](https://developers.facebook.com/docs/graph-api/reference/video/video_insights/).

Each request examines up to ten published posts and returns verified videos from that page of content. **Load more videos** continues through the provider's cursor. A page of posts can contain no video even when more content exists. The UI does not promise an exhaustive inventory or sum lifetime earnings into the selected date range. When the video insight views metric is unavailable, a single-video Page-owned source post may supply the documented `post_video_views` measure, separately labeled rather than substituted for video insights. Videos with a verified Reel permalink are probed for lifetime `fb_reels_total_plays` (which includes replays). No unsupported Reels listing or publishing operation is called, and no Page-wide Reels total is inferred.

Payout and bank-account administration remains in Meta Business Suite for the authorized financial administrator. The CMS provides an owner link to Meta; it does not read bank balances, collect bank credentials, transfer income, or change a Dubai/UAE payout account. Estimated earnings cannot confirm that a payout reached a bank. [Meta payout management](https://en-gb.facebook.com/business/learn/lessons/set-up-manage-payouts).

## Connection checkpoint — November 22, 2026

The owner's Rayan FM browser profile opened Meta Business Suite and verified these existing assets:

| Asset | Verified dashboard value |
| --- | --- |
| Facebook Page | **Rayan FM 90.2**, expected public URL `https://www.facebook.com/RayanFMRadio` |
| Page / asset ID | **`160133870515753`** |
| Business portfolio | **`rayanfm.90.2`**, ID **`1990638468124733`** |
| New developer app | **Rayan FM Analytics**, ID **`4512653662283659`**, associated with that portfolio |

At this checkpoint, the owner had created the new app and it was unpublished. Its selected Page use-case category was **Manage everything on your Page**; that category was not the permission grant used by the integration. The owner authorized the three reporting permissions and the ongoing read-only connection. The installed Page token was verified against app `4512653662283659` and Page `160133870515753`; its `/me` response identified **Rayan FM 90.2**. Its actual grants were `pages_read_engagement`, `pages_show_list`, `read_insights` and Meta's default `public_profile`, with no business-management or posting grant. This dated record does not establish the app's current publishing or verification status.

`GET /me/accounts?fields=id,name,tasks` returned an empty Page list during setup. The authorized owner's direct Page `access_token` field lookup succeeded instead. A private server-side exchange obtained the long-lived User credential, derived and verified the Page credential, then installed only `META_PAGE_ACCESS_TOKEN` in the CMS Worker's encrypted secrets. The App Secret and User token were not installed in the Worker. The temporary input file was deleted after successful installation, and all four existing CMS secrets were preserved.

The token debugger reported a valid Page credential with `expires_at: 0` (no scheduled token expiration) and a finite data-access expiration. This is not a guarantee of permanent access: maintain the connection using its actual expiry, revocation and Page-access state.

Live provider reads succeeded for **7d, 28d and 90d**. Each verified the expected Page identity and returned daily data, current followers and five sampled posts. The 7d/28d rolling unique measurements were available; the unsupported 90d unique measurement stayed unavailable. The initial normalized reports contained **6/27/89 buckets** respectively and withheld full-window totals. Review found that the helper could discard a provider-selected bucket ending after the UTC request boundary; regression tests reproduce that loss and the correction retains those returned buckets. The initial counts alone do not establish upstream processing lag. Recheck actual bucket coverage after deployment. Both monetary probes returned data but remain hidden because currency and units are unverified. Video and Reels limitations below still apply. These provider checks establish the connection; comparison with Business Suite and final browser display checks remain separate validation.

The app dashboard lists some default capabilities as ready for testing, including `business_management`, `public_profile`, and `pages_show_list`. Availability in that dashboard does not mean an access token has those grants. The authorization remains the three read permissions below; `business_management` is not part of it.

## Legacy Page-token setup and read permissions

The legacy Page-only report uses an account with the required Page access and **ANALYZE** task, with these permissions:

```text
pages_show_list
pages_read_engagement
read_insights
```

`pages_show_list` supports selecting the owner's Page; the Insights reference requires a Page token, `read_insights`, `pages_read_engagement`, and the ANALYZE task. The optional video report additionally requires the documented `pages_manage_engagement` permission described above. This CMS uses that grant for read-only Video Insights requests; it does not publish posts, manage messages, change ads, or change payments. [Page Insights requirements](https://developers.facebook.com/docs/graph-api/reference/insights/), [permission reference](https://developers.facebook.com/docs/permissions/).

Use the new app's actual Meta dashboard and Graph API Explorer to authorize the owner and obtain a **Page access token** for the verified Page. A User token may list accessible Pages with `GET /v27.0/me/accounts?fields=id,name,tasks`; selecting the Page is a separate step from generating a User token. Before installation, verify the selected Page token privately with `GET /v27.0/me?fields=id,name`: it must return `160133870515753`. Do not copy token-bearing results or request URLs into issues, screenshots, terminal arguments or chat. [Pages API setup](https://developers.facebook.com/docs/pages-api/getting-started/), [access-token guidance](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/).

Follow the access level shown by the actual app/use-case dashboard. In Meta's App Type access model, **Standard Access** is limited to users with roles on the app; accessing data for other users requires the appropriate **Advanced Access**, Business Verification and any required App Review. Use-case-based apps can present these requirements differently. Owner testing does not prove approval for other users or other Pages. [Meta access levels](https://developers.facebook.com/docs/graph-api/overview/access-levels/).

The legacy server-token path remains available until the owner connects through Facebook Login for Business or explicitly disconnects analytics. Maintain credentials through Meta's supported lifecycle and reauthorize when expired, revoked or invalidated by account/Page access changes. The new flow does not claim automatic perpetual token renewal. Reauthorization does not change the manager's Google Access sign-in. [Token lifecycle](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/).

## Worker configuration and release

| Setting | Storage | Value |
| --- | --- | --- |
| `META_PAGE_ID` | CMS Worker variable | `160133870515753`, verified against the Page token's `/me` response |
| `META_GRAPH_VERSION` | CMS Worker variable | **`v27.0`**; this is the only version currently accepted by the helper |
| `META_PAGE_ACCESS_TOKEN` | CMS Worker secret | Owner-authorized Page access token, never a frontend variable |

Meta currently documents Graph API **v27.0**. Changing this configuration to an unverified version fails closed; supporting a later version requires checking its metrics and updating the implementation/tests. [Platform versioning](https://developers.facebook.com/docs/graph-api/guides/versioning).

The legacy Page-token reporting helper does not require a Worker app secret, app ID, or `business_management` scope. The owner connection requires the app settings listed earlier. Cloudflare Access verifies approved Google identities, and Newsroom roles restrict report access; only `rayanfm90.2@gmail.com` can manage the Facebook connection or financial visibility. The Page token is separate from Google Access, the GA4 service account, and YouTube OAuth.

Set the non-secret variables in `deployment/cms/wrangler.jsonc`. Install the Page token through a private prompt:

```sh
npx wrangler secret put META_PAGE_ACCESS_TOKEN --config deployment/cms/wrangler.jsonc
```

Do not put the token in Git, `VITE_` configuration, public assets, command arguments or diagnostic logs. Local placeholders are in `deployment/cms/.dev.vars.example`; real `.dev.vars` files remain ignored. [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

The original server-token integration stores its token only in Worker secrets. The optional owner connection adds dedicated D1 OAuth state and encrypted connection tables through migration `0032`; migration `0033` stores the financial visibility choice. Staff records and YouTube credentials remain separate. Reports are cached in memory; earnings history and bank details are not written to D1.

```sh
node --test tests/integration/cms/facebook-analytics.test.mjs tests/integration/cms/facebook-route.test.mjs
npm run test:cms:ui
npm run type-check
npm run cms:worker:build
# After private token setup and configuration review:
npm run cms:deploy
```

These tests exercise fixtures and routing; they do not establish live Meta access. Deployment must preserve the existing CMS secrets and Access application. No public-website rebuild is required to update private Facebook reporting.

## Protected API and identity checks

| Route | Behavior |
| --- | --- |
| `GET /api/admin/analytics/facebook/status` | Reporting configuration: `{ configured, pageId, graphVersion }`; resolves the saved OAuth connection in D1 when present, without a Meta request; no query parameters |
| `GET /api/admin/analytics/facebook?range=28d` | Read the verified Page's report; ranges `7d`, `28d`, `90d`, default `28d`; optional `refresh=1` |
| `GET /api/admin/analytics/facebook/videos?range=28d` | Read verified sampled video views and permitted earnings; optional safe `cursor` and `refresh=1` |
| `GET /api/admin/analytics/facebook/access` | Read the saved visibility choice and the current identity's financial/read-management permissions |
| `PUT /api/admin/analytics/facebook/access` | Owner + CSRF only; JSON `{ "visibility": "owner_only" }` or `{ "visibility": "newsroom_viewers" }` |
| `GET /api/admin/oauth/facebook/status` | Owner-only safe connection metadata, never token values |
| `POST /api/admin/oauth/facebook/connect` | Owner + CSRF only; empty JSON object starts browser-bound authorization |
| `GET /api/admin/oauth/facebook/callback` | Owner-bound, expiring, single-use authorization callback |
| `DELETE /api/admin/oauth/facebook/connection` | Owner + CSRF only; disable analytics connection without changing Meta assets or the legacy Comments token |

Report routes require the existing verified Google Access identity and the explicit Facebook report capability, or the permanent owner. Connection and settings changes require the exact owner. Reporting requests reject cross-site access and return `private, no-store` without public CORS. Only the documented methods and query fields are accepted before a provider call.

`configured: true` means the strict server settings are present, **not** that Meta access works. Missing/invalid settings return `{ configured: false, pageId: null, graphVersion: null }`. Each uncached report starts with `GET https://graph.facebook.com/v27.0/me?fields=id,name` using the Page token; a different identity fails before other Page data can be returned. The client cannot select another Page, version, endpoint, or token.

Analytics provider reads use fixed `graph.facebook.com` URLs, GET, a server-side `Authorization: Bearer` header, bounded JSON and deadlines, and manual redirect rejection. Owner OAuth token exchanges use server-side POST form bodies to keep codes and credentials out of URLs. Pagination URLs are never followed: they can contain access tokens. Only normalized, approved fields enter the CMS response/cache.

## Periods, coverage and metric meaning

The requested 7/28/90-day window uses **completed UTC request dates**, ending yesterday, with explicit `since`/`until` timestamps. These inputs select Meta's reporting buckets; they do not clip a bucket's returned end timestamp to UTC midnight. Meta documents that the `since` date's data is included in the first returned value. The helper does **not** claim to know Meta's reporting timezone: `period.providerTimeZone` is `null`. It preserves returned `end_time` values, including their offsets, as `endTime`; chart dates label the **provider bucket end**, not an assumed local day. Metric `asOf` describes the actual returned bucket or current-stock observation. Displayed additive sums refer to the returned provider buckets, rather than asserting exact UTC event boundaries.

Views and engagement totals are additive sums of daily buckets only when all expected consecutive buckets exist. Their `coverage` contains `expectedDays`, `observedDays`, and `complete`. Missing data remains visible in daily rows where available, while an incomplete total is `null` with `incomplete_coverage`. Coverage does not establish an undocumented provider timezone or final calendar completeness. Meta documents a maximum 90-day `since`/`until` query and notes that many metrics update daily. [Insights limitations and periods](https://developers.facebook.com/docs/graph-api/reference/insights/).

| Card | Source and interpretation |
| --- | --- |
| Content views | `page_media_view`: returned content play/display counts; available complete daily sum |
| Unique viewers | `page_total_media_view_unique`: provider **week** for 7d or **days_28** for 28d, with the aggregate end matching the last returned daily-unique bucket |
| Followers | Page field **`followers_count`**: current stock with its observation time, not gains during the range |
| Engagement | `page_post_engagements`: available complete daily sum; unsupported access/metric remains unavailable |

Daily unique viewers are **never summed** into a range or monthly unique count. There is no documented 90-day period for this unique metric, so the 90d unique card is `null` / `unsupported_period`. A missing matching aggregate yields `aggregation_end_mismatch`; a different rolling end is not silently substituted. Follower snapshots and the lifetime-stock `page_follows` metric are not summed or relabeled as new followers. [Insights metric periods](https://developers.facebook.com/docs/graph-api/reference/insights/), [Page `followers_count`](https://developers.facebook.com/docs/graph-api/reference/page/).

Each summary metric includes `status`, `value`, `source`, `reason`, `period`, and `asOf`, plus coverage when applicable. Valid numeric zero is retained; absent, unsupported, withheld, partial or failed data is `null` with a reason. The daily rows contain primitive numeric/null values. Page identity can be verified while an individual metric is unavailable; this is not zero activity.

## Published content, videos and Reels

The content section examines **at most five returned Page-owned published posts created within the request window**. It sorts those candidates by available **lifetime** `post_media_view` counts. This is a bounded sample, not the global top five among all posts or a ranking of views earned only during the selected window. `scope`, `metricPeriod`, `limit`, and `hasMore` keep that distinction explicit. Post reactions, comments and shares are separate native counts; they are not added into a fabricated Page/post engagement metric. Unsupported post measures remain independently unavailable. [Published posts](https://developers.facebook.com/docs/graph-api/reference/page/published_posts/), [post insight metrics](https://developers.facebook.com/docs/graph-api/reference/insights/).

The separate paginated video report described above requires an appropriately authorized Page credential. The historical grant at the November checkpoint omitted `pages_manage_engagement`, so it does not establish video authorization. The Page Video Reels reference does not document a readable listing operation; the connector discovers eligible video attachments instead and invokes no publishing operation. [Video Insights requirements](https://developers.facebook.com/docs/graph-api/reference/video/video_insights/), [Page Video Reels](https://developers.facebook.com/docs/graph-api/reference/page/video_reels/).

## Monetization

The helper probes `content_monetization_earnings` and `monetization_approximate_earnings` **independently**. A denied or unsupported monetary metric does not remove valid activity reports. Meta describes these as estimates, not settled payouts, and marks content monetization earnings as in development. [Meta earnings metric reference](https://developers.facebook.com/docs/graph-api/reference/insights).

Those two Page-level metrics have unverified currency and units by default. The owner-only earnings verification panel exposes complete scalar series totals without currency, with the first/last provider bucket-end timestamps and bucket count. No raw response, tokens, or structured monetary values are exposed. Compare each metric independently against the same Page and matching dates in Business Suite, ideally across multiple nonzero windows. Only after currency and scale are independently verified, configure server-only `META_CONTENT_MONETIZATION_UNIT` and/or `META_APPROXIMATE_EARNINGS_UNIT` with the verified ISO currency and divisor (format `CUR:1` or `CUR:100`; examples are syntax, not a claim about actual units). Unconfigured or malformed settings remain unavailable. Incomplete or non-scalar coverage will not produce a monetary total even after configuration. The documented U.S.-cent conversion applies only to the distinct `total_video_ad_break_earnings` video metric; it must not be copied onto unverified Page-level revenue metrics. Verification values are removed from every non-owner response, even when financial visibility is shared.

## Caching, quotas and safe diagnostics

Reports cache for **15 minutes per Worker isolate**. The cache separates Page ID, pinned version, a hashed token identity, range and current UTC request day; token rotation or midnight cannot reuse the previous identity/window. Concurrent loads coalesce, and a manual `refresh=1` has a **60-second cooldown**.

Outbound concurrency is limited to **three**. Transient failures have at most one bounded retry, each request includes a body-read timeout, and the entire load has a deadline. Meta throttle codes and `Retry-After` establish a per-credential cooldown shared across ranges and queued requests within the isolate. There is no claim of a globally coordinated quota counter across Cloudflare locations. [Meta rate limiting](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/).

Errors are classified by Graph error code as well as HTTP status: expired/invalid-token codes become `facebook_analytics_reconnect_required`, permission errors remain distinct, and unsupported metrics can fail independently. Logs contain only a fixed event and safe error code. Do not log raw provider messages/bodies, tokens, headers, paging URLs, post content, or complete requests. Existing CMS invocation logging and tracing remain disabled; no new logging of Meta credentials is introduced. [Graph error handling](https://developers.facebook.com/docs/graph-api/guides/error-handling/).

## Verify the real connection

After installing the Page token or completing the owner connection, confirm status, then load a report and verify the returned Page ID/name. Compare available metrics with Meta Business Suite using their actual bucket ends, coverage and supported rolling periods. Inspect each of 7d/28d/90d once, confirm the 90d unique card stays unavailable, and check current followers separately. Verify no-data nulls and actual zeros render distinctly; incomplete daily coverage must not produce a fabricated total. Check supported per-video ad-break earnings against the same video's lifetime report, and verify missing video/Reels or unverified Page monetary values remain explained as unavailable.

| Result | Action |
| --- | --- |
| `facebook_analytics_not_configured` | Check the Page ID, exact `v27.0` setting and privately installed Page token |
| `facebook_analytics_page_mismatch` | Obtain a Page token whose `/me` identity matches the configured Page; a User token is not interchangeable |
| `facebook_analytics_reconnect_required` | Reauthorize or replace the expired/revoked Page credential through Meta; keep the CMS Google session |
| `facebook_analytics_permission_denied` | Check the specific report's documented grants, app access level and Page access; video earnings need the additional Video Insights grant and a Page administrator |
| `facebook_analytics_metric_unavailable` | Check current metric availability; other supported sections can remain usable |
| `facebook_analytics_refresh_limited` / `facebook_analytics_rate_limited` | Respect cooldown/`Retry-After`, rather than repeatedly refreshing |
| `no_data` / `incomplete_coverage` / `aggregation_end_mismatch` | Treat the affected value as unavailable and inspect available bucket coverage/end times |
| `unknown_currency_unit` | Keep that Page monetary metric unavailable until its currency and scale are verified; the separately documented video ad-break USD metric has its own conversion |

Keep the connection checkpoint based on actual `/me`, token metadata and real report evidence. A locally passing fixture suite or visible Business Suite Page alone is not proof that the app can retrieve Insights. After token replacement, repeat the identity and three-range checks without recording credential values.
