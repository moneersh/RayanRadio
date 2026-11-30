# Instagram analytics in the CMS

**Unified Analytics → Instagram** reports the station's Professional account through a separate, read-only Instagram API with Facebook Login connection. The Vue module lives in `admin/src/analytics/InstagramAnalytics.vue`; the provider helper is `server/cms/instagram-analytics.mjs`. It uses the existing CMS manager's Google-only Access authentication.

## Verified assets and connection checkpoint

On November 22, 2026, the owner's Rayan FM Chrome profile opened Meta Business Suite → Instagram accounts → Connected assets. It showed:

| Asset | Verified value |
| --- | --- |
| Instagram account | **@rayanfm.90.2** |
| Instagram API account ID | **`17841471030277687`** |
| Business Suite asset ID | `452036081335787`; this is not the API account ID |
| Owner portfolio | **rayanfm.90.2**, `1990638468124733` |
| Connected Facebook Page | **Rayan FM 90.2**, `160133870515753` |
| Existing developer app | **Rayan FM Analytics**, `4512653662283659` |

The Page link was established at that checkpoint. On November 29, 2026, the owner completed the separate Instagram authorization, and live CMS reporting was verified as recorded below. The Facebook Page credential remains separate.

## Read permissions and token type

Use **Instagram API with Facebook Login**, with these read permissions:

```text
instagram_basic
instagram_manage_insights
pages_read_engagement
pages_show_list
```

The first three support reporting; `pages_show_list` supports Page discovery. The current Insights references require a **Facebook User access token**. The installed Facebook **Page** token is not interchangeable. Reusing the app does not automatically add Instagram grants to an existing credential. [Insights requirements](https://developers.facebook.com/documentation/instagram-platform/insights), [Facebook Login setup](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/get-started).

Meta's app category can expose messaging and publishing options. Authorize only the read scopes above for the verified Rayan FM assets. Do not request posting, comment-management, messaging, ads-management or business-management scopes just to populate a missing report. Some Business Manager role configurations can require additional access; stop and review the actual provider error and authorization before expanding scope.

Own-account testing and a visible Business Suite account do not prove access for other accounts or users. App Review, Advanced Access or verification may apply to broader use. Keep the existing app's publication/access state unless separately authorized.

## Worker configuration

| Setting | Location | Value |
| --- | --- | --- |
| `META_GRAPH_VERSION` | Worker variable | `v27.0`, shared pinned version |
| `META_PAGE_ID` | Worker variable | `160133870515753` |
| `INSTAGRAM_ACCOUNT_ID` | Worker variable | `17841471030277687` |
| `INSTAGRAM_ACCESS_TOKEN` | Worker secret | Separately authorized Facebook User token with Instagram read grants |

Install the real User credential privately:

```sh
npx wrangler secret put INSTAGRAM_ACCESS_TOKEN --config deployment/cms/wrangler.jsonc
```

Do not place credentials in command arguments, Git, `VITE_` variables, screenshots, chat, public assets, browser storage or diagnostic output. The CMS has no token input field. Preserve the existing `META_PAGE_ACCESS_TOKEN`, GA4, YouTube, CSRF and encryption secrets. [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

Check the token's actual app, type, grants, asset scope, expiry and data-access metadata privately. A long-lived User credential is still finite and revocable; this module does not provide an automatic Meta OAuth renewal flow. Renew the connection through Meta's supported lifecycle and update only the Instagram secret. A revoked Instagram credential must not log the manager out of Google Access or replace the Facebook Page credential.

The integration adds no D1 tables, migrations or historical snapshots. Reports cache only in Worker memory. Staff, YouTube encrypted credentials and other reporting connections retain their current storage.

Reports cache for 15 minutes per isolate; manual refresh has a 60-second cooldown. Cache keys include the pinned Page/account, API version, hashed credential identity, range and UTC request day. A full bounded report makes at most 23 initial provider reads, with at most three concurrent requests, bounded deadlines and one bounded transient retry per request. Provider rate limits apply across ranges for the credential within the isolate. There is no global quota-coordination claim.

## Private API and identity

| Endpoint | Behavior |
| --- | --- |
| `GET /api/admin/analytics/instagram/status` | Strict configuration status only; no provider or D1 request |
| `GET /api/admin/analytics/instagram?range=28d` | Pinned account report; `7d`, `28d`, `90d`, default `28d`; optional `refresh=1` |

Both endpoints authenticate the existing manager before configuration or provider reads, require same-origin requests, reject unsupported methods/query parameters, and return private, non-cacheable responses without public CORS. There is no public Instagram analytics alias.

An uncached report verifies the configured Page's `instagram_business_account` link against the pinned account, then reads the matching Instagram identity. A different Page/account fails closed. Clients cannot choose another account, version, provider URL or token. Provider requests use fixed `graph.facebook.com` URLs, server-side Bearer headers, GET, bounded bodies/deadlines and rejected redirects. Token-bearing pagination URLs are never followed.

## Metric meaning

The selected date window uses completed UTC request dates, ending yesterday, with Instagram's documented inclusive `since`/`until` inputs. Returned provider bucket end timestamps retain their offsets; the helper does not infer Meta's reporting timezone. The live provider limits account Insights requests to a span of 30 days. The 7-day and 28-day account reports work; a 90-day selection still supplies independent current followers, sampled media, current Stories and the separately labeled audience distributions. Its account totals and daily reach have an explicit unsupported-range reason. No 28-day total is relabeled as 90 days, and daily or chunked unique counts are never added into a longer-window audience total. [Account Insights](https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights).

| Display | Source and interpretation |
| --- | --- |
| Followers | IG User `followers_count`, a current account snapshot |
| Views | Account `views`, direct `total_value` for the request |
| Accounts reached | Account `reach`, direct `total_value`; never a sum of daily unique reach |
| Accounts engaged | Account `accounts_engaged`, direct `total_value`; never a daily sum |
| Interactions | Account `total_interactions`, direct `total_value` |
| Daily chart | Account `reach` time series with original bucket end timestamps |
| Profile views | Unavailable until a currently supported source is verified |

The current account metric table omits `profile_views`, whose time series was deprecated. Older `impressions`, `plays` and `video_views` examples must not be substituted for current `views`. [Instagram changelog](https://developers.facebook.com/documentation/instagram-platform/changelog).

Published-media rows are a bounded sample of at most five returned posts/Reels published in the selected window. Their Views, Reach, Interactions, Likes, Comments, Saves and Shares are **lifetime readings**, not activity earned only during the selected dates. Only metrics documented for the returned media product type are requested. The sample is not a complete post count or a global top-content ranking. [Media Insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights).

Stories are a separate, bounded snapshot of currently available Stories, normally the current 24 hours. They are not a historical archive for the selected 7/28/90-day range. Missing or withheld Story measurements stay unavailable. [Stories reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/stories).

Audience country distributions use Meta's own `this_month` timeframe (last 30 days), independent of the selected report dates. They are partial reported audience distributions; never sum them into the account's follower count or relabel 30 days as the selected 28 days. Privacy thresholds, unsupported periods and insufficient data can leave them unavailable.

No supported standard Instagram earnings source has been established. The module does not probe Facebook earnings endpoints using Instagram IDs or infer earnings from views.

Valid numeric zero stays zero. Missing, unsupported, withheld, partial or failed measurements remain unavailable with a safe reason. A failed section does not replace available independent account measurements with zero.

## Verification and release

```sh
node --test tests/integration/cms/instagram*.test.mjs
npm run test:cms:ui
npm run type-check
npm run lint:check
npm run cms:worker:build
# After reviewing the exact account, authorized scopes and secret setup:
npm run cms:deploy
```

Fixture tests establish parser, access and failure behavior, not live provider access. Verify the real Page link and Instagram username through the authorized API, inspect actual 7/28/90-day responses, and compare available fields with Meta Business Suite using the same metric definitions and provider periods. Verify current followers separately, direct reach totals without summing daily uniques, unavailable-vs-zero rendering, Story snapshot labels, demographic timeframe labels, cooldowns and the absence of credential values in outputs.

Maintain the checkpoint above with actual authorization/report evidence. If authorization is pending, the CMS must show setup required rather than sample figures. Token expiry, missing permissions and a mismatched account remain distinct from a missing Google CMS session.

## Live connection verification — November 29, 2026

The owner authorized the existing **Rayan FM Analytics** app and approved extending the credential and storing it in the CMS Worker. Meta's live `/me/permissions` response confirmed `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement`, `pages_show_list` and the default `public_profile` grant. The Page lookup returned **Rayan FM 90.2**, `160133870515753`, linked to Instagram account `17841471030277687`; the Instagram identity returned **@rayanfm.90.2**, **Rayan FM Syria**.

Meta's own token debugger verified the extended credential as a valid **User** token for app `4512653662283659`, with those same read scopes. It reported **Expires: Never** and a separate finite data-access expiration of **February 27, 2027, 7:34 AM America/Denver** (`1803738857`, 14:34:17 UTC). This observed metadata takes precedence over an assumed 60-day token lifetime. Access remains revocable; review and renew the authorization before its actual data-access deadline. The CMS does not automatically renew Meta authorization.

The credential was transferred directly from Meta's UI to the Cloudflare production **Secret** field. The dashboard displayed `INSTAGRAM_ACCESS_TOKEN` as **Value encrypted**, and a CLI secret-name inventory confirmed its presence alongside the existing secrets. No credential was printed, placed in source control, or substituted for `META_PAGE_ACCESS_TOKEN`. Cloudflare deployed secret version `548260d9-4db8-4c52-aaba-662be819e4b5`.

The authenticated CMS displayed these live readings on November 29, around 7:40 AM America/Denver:

| Measurement | 7-day request, November 22–28 | 28-day request, November 1–28 |
| --- | ---: | ---: |
| Current followers, independent of request dates | 12,413 | 12,413 |
| Content views | 104,914 | 336,859 |
| Accounts reached | 41,584 | 91,249 |
| Accounts engaged | 4,578 | 10,961 |
| Total interactions | 8,614 | 26,513 |

The daily reach chart, two Reels in the returned bounded sample and all three audience-country tables populated. No current Story rows were returned. Profile views and earnings retained their documented unavailable states. These are observed snapshots, rather than fixed expected values for future refreshes or a completed Business Suite comparison.

A direct 90-day account-reach request for August 31–November 28 returned Meta error `100`: **There cannot be more than 30 days (2592000 s) between since and until.** This establishes a request-span limit independently of Meta's documented 90-day retention. The CMS now identifies that range limitation explicitly and avoids the five rejected account-Insights requests; independent sections continue to load.

A fresh Facebook report continued to identify the Page, current followers and sampled posts using the unchanged Page credential. Its core Page Insights returned empty measurements (`no_data`), rather than a provider permission error. That observation does not establish a Facebook authorization failure or successful availability of its missing Insights metrics; no Facebook permission or credential change was made during this Instagram setup.

CMS version `1420bde5-87b2-4ab2-9d32-5c6932f8c524` deploys the reporting-span guard and explanation while retaining the installed secrets. All **214 CMS integration tests**, **221 CMS UI tests**, type checks, lint, the production build and Worker dry run passed. Post-deployment browser checks confirmed fresh 28-day metrics, the corrected 90-day limit message, and the populated dashboard. The current follower snapshot had advanced to **12,415** at about 7:46 AM America/Denver; the 28-day account totals above were unchanged.
