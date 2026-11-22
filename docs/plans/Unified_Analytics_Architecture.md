# Rayan FM | Unified Analytics Architecture

**Project:** Rayan FM 90.2 / Rayan Digital Media  
**Prepared:** November 21, 2026  
**Document type:** Technical architecture proposal  
**Status:** Future development plan — no changes deployed

## 1. Purpose and agreed scope

Extend the existing administration site at **`admin.rayanfm.net`** with **one Unified Analytics area**. Introduce data sources in this specific sequence:

1. **Google Analytics 4** — website performance (**first implementation**).
2. **YouTube Analytics** — channel viewing, audiences, and, with authorization, earnings.
3. **Facebook Analytics** — Facebook Page and content insights.
4. **Shoutstream / Live Radio Analytics** — broadcast listenership, depending on provider interfaces.

The current CMS function — uploading employee profile photos, entering staff names/details, and removing staff profiles from the public website — **stays unchanged**. Analytics are administrative reporting only; this proposal does not add posting, editing shows, employee management, accounting, or broadcast controls.

## 2. Existing setup vs. items to confirm

| Component | What we discussed | Status |
|---|---|---|
| Public website | `rayanfm.net`, Vue.js | Existing, user-reported |
| CMS | `admin.rayanfm.net`, same Vue application/repository, different routes/domains | Existing, user-reported |
| Admin access | Cloudflare Zero Trust / Access with Google authentication; restricted to one approved email | Existing, user-reported; API coverage not checked |
| Backend | Cloudflare Workers with JavaScript/Node-compatible code | Existing, user-reported |
| Database | Cloudflare database, likely D1 | **Confirm actual product / bindings** |
| Google Analytics | GA4 tracks website; administrator access available | Existing, user-reported |
| YouTube | YouTube Data API used; authentication method unknown | Existing, user-reported |
| Meta | Meta Developer account access; no app assumed for proposal | Existing account, app not yet confirmed |
| Radio provider | Shoutstream.co.uk | Existing, user-reported; streaming server and stats API unknown |

**Design principle:** Keep the public app and CMS working as they are. Add protected backend endpoints for analytics; never send Google/Meta tokens, service-account keys, or other credentials to the Vue browser bundle.

## 3. Architecture (boxes and arrows)

```mermaid
flowchart TB
    subgraph Frontends["Existing Vue project / separate hostnames"]
        PUB["rayanfm.net | Public website"]
        ADM["admin.rayanfm.net | Existing CMS + Unified Analytics"]
    end

    VIS["Website visitors"] --> PUB
    PUB -- "GA4 events (consent-aware)" --> GA4[("GA4 property")]

    STAFF["Authorized Rayan FM admin"] --> ACCESS["Cloudflare Access + Google sign-in"]
    ACCESS --> ADM
    ADM -- "HTTPS /api/admin/analytics/*" --> API["Cloudflare Worker | Verify Access identity + permissions"]

    API --> GAD["Google Analytics Data API"]
    GAD --> GA4
    API --> YTA["YouTube Analytics API | OAuth"]
    API --> META["Meta Graph API | Page token"]
    API --> RADIO["Shoutstream statistics interface | To verify"]

    API <--> D1[("Cloudflare D1 | optional verified cache / history")]
    API --> ADM

    SCHED["Workers scheduled job | optional"] --> API
```

**Important:** The above is a *target architecture*, not a claim that all four external APIs or Cloudflare D1 are already connected. If Workers are deployed under a different hostname, Access or equivalent authorization must also protect all admin API routes.

## 4. Data flow: the Google Analytics starting point

```mermaid
sequenceDiagram
    actor Admin
    participant CMS as Vue CMS (admin.rayanfm.net)
    participant Access as Cloudflare Access
    participant W as Cloudflare Worker
    participant GA as GA4 Data API
    participant DB as D1 (optional)
    Admin->>Access: Authenticate with approved Google account
    Access-->>CMS: Permit protected CMS session
    CMS->>W: GET /api/admin/analytics/google?range=28d
    W->>W: Verify Access token + admin authorization
    opt Cached report is fresh
        W->>DB: Retrieve cached aggregate
        DB-->>W: Metrics
    end
    alt Missing or expired cached result
        W->>GA: Authorized runReport query
        GA-->>W: Website metrics and dimensions
        opt Historical snapshots are enabled
            W->>DB: Save aggregated result and timestamp
        end
    end
    W-->>CMS: Small normalized JSON response
    CMS-->>Admin: Cards, charts, top pages and countries
```

**GA4 is the website analytics source.** You do **not** upload your Cloudflare database into GA4 to build this dashboard. The Worker requests aggregate reports directly from the GA4 Data API. D1 can cache those reports or keep snapshots, if desired.

## 5. What each analytics module should show

| Module | Primary data source | Initial metrics | Constraints |
|---|---|---|---|
| **1. Website** | Google Analytics Data API (GA4) | Active users, sessions, views, top pages, traffic source/medium, country, trend | Property ID, authorized read access, consent/privacy rules; GA reporting has latency and thresholds |
| **2. YouTube** | YouTube Analytics API; existing YouTube Data API for metadata | Views, watch time, subscribers where supported, top videos, country, estimated revenue (if authorized) | OAuth for channel; monetary scope distinct; reports/earnings depend on access and API availability |
| **3. Facebook** | Meta Graph API for Page Insights | Page followers, content views/engagement and available audience insights | Page access token, app permissions/review as required; metrics can be deprecated; earnings may not be API-accessible |
| **4. Radio** | Shoutstream provider API, SHOUTcast/Icecast stats, or reports | Current listeners, peak concurrency, time-series listener counts, geography if exposed | **No Shoutstream endpoint verified**; exact listening hours require connection-duration logs or provider reports |

**Do not add the four platforms' “views” into a single grand total.** A website pageview, a YouTube view, a Facebook media view, and a concurrent radio listener are different measurements. Show each platform separately with consistent reporting dates and visible labels.

## 6. Google Analytics dashboard: first release

**Location:** `admin.rayanfm.net` > **Unified Analytics** > **Website / Google Analytics**.

```text
+--------------------------------------------------------------------+
| RAYAN FM CMS                         [7 days | 28 days | 90 days]  |
+----------------------------+---------------------------------------+
| Existing: Staff Profiles   | Unified Analytics                     |
|                            |  [Website] YouTube Facebook Radio    |
| + Add employee             |                                       |
| + Upload photo             |  [Active users] [Sessions] [Views]   |
| + Delete employee          |  [Trend vs. previous period]          |
|                            |                                       |
|                            |  Website visitors over time          |
|                            |  ---------------------------------    |
|                            |  Top pages | Traffic sources          |
|                            |  Countries | Last updated             |
+----------------------------+---------------------------------------+
```

**Initial reporting filters:** last 7, 28, and 90 days; compare to previous period. Use the GA4 property's reporting timezone for date boundaries and show the last successful refresh time. If a connection fails, show a helpful error rather than zero-valued fake statistics.

**Suggested backend endpoint (illustrative, not yet implemented):**

```http
GET /api/admin/analytics/google?period=28d
Authorization: Cloudflare Access-verified browser session
```

**Illustrative response contract:**

```json
{
  "platform": "ga4",
  "period": "28d",
  "timezone": "PROPERTY_TIMEZONE",
  "updatedAt": "ISO-8601_TIMESTAMP",
  "metrics": { "activeUsers": null, "sessions": null, "screenPageViews": null },
  "topPages": [],
  "countries": [],
  "trafficSources": [],
  "dailyTrend": [],
  "status": "not_connected"
}
```

`null` and empty arrays above are **placeholders**, not real Rayan FM analytics.

## 7. Implementation sequence

### Phase 1 — Google Analytics (build first)

1. Confirm **GA4 property ID**, current tracking configuration, consent controls, and user permissions.
2. Enable the **Google Analytics Data API** in the Google Cloud project.
3. Choose the smallest practical server-side authorization method: a read-only service account granted GA4 property access, or server-side OAuth. Configure its secret securely in Cloudflare Workers; never in `VITE_*` variables.
4. Add a Worker endpoint to request aggregate metrics with `runReport`; test dates, dimensions, quotas, and errors.
5. Verify that every analytics endpoint checks Cloudflare Access identity and authorization, not only the CMS page route.
6. Add Vue cards, trend chart, top pages, countries, source/medium, and loading/error states.
7. Optionally add a **D1** snapshot/cache after verifying D1 is the actual database in use. Keep only necessary aggregate data.

**Acceptance:** Only the allowed administrator can open the dashboard **and call the API**; values match GA4 reports closely enough after taking timezone, reporting identity, filtering, and reporting delays into account; existing employee-profile features still work.

### Phase 2 — YouTube Analytics (later)

- Keep the existing YouTube **Data API** for public video metadata; it is not a replacement for channel Analytics.
- Enable **YouTube Analytics API** and authorize the channel owner using OAuth 2.0.
- Prefer read-only scope `yt-analytics.readonly`; request `yt-analytics-monetary.readonly` **only if** earnings reporting is required and permitted.
- Store and rotate refresh tokens on the server; verify the authorized channel ID.
- Add views, watch time, top videos, location mix, and optional earnings. Note monetary data are platform estimates and can be revised.

### Phase 3 — Facebook Analytics (later)

- Create or review a **Meta developer app** and associate the Rayan FM Page/business as appropriate.
- Test Page access via Graph API Explorer, then implement server-side Page token management.
- Request only permissions required for available Insights (such as `pages_read_engagement` and `read_insights`, subject to Meta's current review requirements).
- Inspect supported Page Insight metrics before development: Meta deprecated several metrics in 2026 and may restrict visibility. Do not promise Facebook monetization reports through Graph API without validation.

### Phase 4 — Shoutstream Radio Analytics (last)

- Identify Shoutstream plan, server type (SHOUTcast, Icecast, or proprietary), panel, and published/authorized stats interface.
- Verify permitted authentication, rate limits, listener statistics, report/export options, privacy rules, and whether the endpoint exposes audience geography or duration.
- Poll periodically through a Worker and optionally store time-series snapshots in D1.
- Display “listeners now” and peak listeners if exposed. Label trends as concurrent-connection snapshots; do not infer exact unique listeners or total listening hours from snapshots alone.

## 8. Security, operations, and privacy

- Cloudflare Access login on the CMS is good **defense in depth**, but the Worker **must verify** the Access JWT or use another server-side mechanism to enforce each admin API call. CORS and hiding Vue routes are **not** authorization.
- Allowlist the approved Google identity explicitly; enable strong MFA for that account and avoid shared credentials when more admins are added.
- Keep external OAuth refresh tokens, API credentials, and client secrets in encrypted Workers secrets/server-only storage; log no tokens or personally identifiable visitor details.
- Apply read-only permissions and least privilege; verify access controls after every new module.
- Show platform name, timeframe, metric definition, source, and last update. Use scheduled/background fetching only if API quotas, permission terms, and operating costs justify it.
- Display aggregate reporting rather than exporting visitor-level data; document retention and respect analytics consent configuration.
- Use separate failure and retry handling for each provider: a Meta or Shoutstream error must not break the Website dashboard.

## 9. Decisions still required

| Decision | Needed before |
|---|---|
| Confirm whether Cloudflare database is **D1** and how Workers are bound | Historical caching |
| Verify Access protection for **all** Worker admin routes | Deploying any analytics API |
| Confirm GA4 property ID and server-to-GA4 authorization | Phase 1 |
| Verify OAuth credentials and authorized YouTube channel | Phase 2 |
| Identify Meta app, Page token, allowed metrics and permissions | Phase 3 |
| Obtain actual Shoutstream stats documentation or server panel details | Phase 4 |

## 10. Reference documentation

- Google Analytics Data API: https://developers.google.com/analytics/devguides/reporting/data/v1
- GA4 `runReport`: https://developers.google.com/analytics/devguides/reporting/data/v1/basics
- YouTube Analytics API: https://developers.google.com/youtube/analytics/reference
- Meta Page Insights reference (metrics change): https://developers.facebook.com/docs/graph-api/reference/insights/
- Cloudflare Access documentation: https://developers.cloudflare.com/cloudflare-one/identity/
- Cloudflare Workers documentation: https://developers.cloudflare.com/workers/
- Cloudflare D1 documentation: https://developers.cloudflare.com/d1/

---

**Scope boundary:** This file documents the analytics *architecture*. It is separate from the future CMS feature proposal and separate from the broadcasting/copyright guide. No software changes have been made.
