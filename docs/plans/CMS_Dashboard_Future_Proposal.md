# Rayan FM | Simple CMS Dashboard — Future Development Proposal

**Project:** Rayan FM 90.2 / Rayan Digital Media  
**Prepared:** November 21, 2026  
**Document status:** Proposal only · **Future work, not scheduled**  
**Target:** Existing `admin.rayanfm.net` CMS

## 1. The request in one sentence

Keep the current employee-profile CMS unchanged and add **one simple Unified Analytics dashboard** in four stages, in this exact order: **Google Analytics → YouTube Analytics → Facebook Analytics → Shoutstream Analytics**.

## 2. Current CMS — preserve as-is

The current administration system supports Rayan FM's public website employee-profile content:

- Upload an employee's photo.
- Add the employee's name and profile details.
- Delete employee profiles from the public website.

This proposal does **not** replace or redesign that feature, change the public site, or ask for a migration to a separate repository. The CMS is part of the existing Vue application, served on `admin.rayanfm.net` while the website is served on `rayanfm.net`. Admin login reportedly uses Cloudflare Zero Trust / Access and Google authentication limited to one email address.

## 3. Proposed dashboard structure

```mermaid
flowchart TB
    CMS["Rayan FM Admin | admin.rayanfm.net"]
    CMS --> PROFILES["Existing Employee Profiles | Unchanged"]
    CMS --> UA["New Unified Analytics | Future work"]
    UA --> GA["1. Website | Google Analytics 4"]
    UA --> YT["2. YouTube Analytics"]
    UA --> FB["3. Facebook Analytics"]
    UA --> RADIO["4. Radio | Shoutstream Analytics"]
```

**Navigation (future):**

```text
Rayan FM CMS
├── Employee Profiles        [EXISTING — no changes]
└── Unified Analytics        [NEW — future]
    ├── Website / Google     [PHASE 1]
    ├── YouTube              [PHASE 2]
    ├── Facebook             [PHASE 3]
    └── Shoutstream / Radio  [PHASE 4]
```

### Shared user-interface pattern

Every analytics tab should look familiar: a **7 / 28 / 90-day selector**, four or fewer headline cards, one trend chart, one small ranked list, and a **last refreshed** label. Show unavailable data honestly and label every statistic by platform; no made-up revenue or traffic numbers.

## 4. Four future modules

| Order | Module | Show first | Special note |
|---|---|---|---|
| **1** | **Website / GA4** | Active users, sessions, page views, top pages, visitor countries, traffic sources | **First to build** using GA4 Data API |
| **2** | **YouTube** | Views, watch time, top videos, countries, and earnings if authorized | YouTube Analytics API; existing Data API alone is insufficient |
| **3** | **Facebook** | Followers, available media views/engagement, best posts | Meta Graph API; permissions and available metrics must be checked |
| **4** | **Shoutstream** | Current listeners, peak listeners, audience trend | Stats API/server format unverified; duration/geography may not exist |

The social platforms and radio stream use **different definitions of a view or listener**. Display the metrics side by side; do not add them into a single total.

## 5. Minimal future layout

```text
+----------------------------------------------------------------+
| RAYAN FM CMS                       Analytics period: [28 days v] |
+--------------------------+-------------------------------------+
| Employee Profiles        | UNIFIED ANALYTICS                   |
|                          | [Website] YouTube Facebook Radio    |
| Add employee             |                                     |
| Upload photo             | [Users]   [Sessions]  [Page views]  |
| Delete employee          |                                     |
|                          | Visitors over time                  |
|                          | __________________________________  |
|                          |                                     |
|                          | Top pages           Top countries  |
|                          | Last updated: --                   |
+--------------------------+-------------------------------------+
```

When only the first phase is ready, the other three tabs can display **“Planned — not yet connected”** instead of dead controls or simulated data.

## 6. Implementation approach (future, not authorized now)

**Existing technology:** Vue frontend, Cloudflare Workers backend, Cloudflare Access authentication; a Cloudflare database was mentioned but its exact product (possibly D1) remains to be verified.

1. First review and protect existing admin API routes, not just the admin page. Preserve the employee-profile workflow.
2. Add a read-only analytics section to the Vue CMS and a protected Cloudflare Worker reporting endpoint.
3. Implement GA4 Data API read access for the Rayan FM GA4 property and display aggregate reports.
4. Later add independent connectors for YouTube Analytics, Meta Graph API, and the verified Shoutstream statistics interface — **one at a time**.
5. Optional: cache aggregate snapshots in D1 only after confirming D1 is in use and data retention/privacy requirements.

```mermaid
flowchart LR
    A["Authorized CMS user"] --> B["Cloudflare Access / Google sign-in"]
    B --> C["Vue Unified Analytics tab"]
    C --> W["Cloudflare Worker | Authorization check"]
    W --> GA["GA4 Data API | Phase 1"]
    W -. future .-> YT["YouTube Analytics API | Phase 2"]
    W -. future .-> M["Meta Graph API | Phase 3"]
    W -. future .-> R["Shoutstream stats | Phase 4"]
    W -. optional .-> D[("D1 aggregate cache")]
```

## 7. What is explicitly out of scope

No staff directory redesign, hiring or payroll, accounting, production tracking, publishing automation, copyright management, music licensing workflow, Google Ads management, a new Vue application, or a new business registration. Those may be studied separately if needed.

## 8. Success criteria when the project is approved

- Existing staff-profile upload/add/delete operations still work exactly as before.
- The authorized administrator can see working GA4 totals and simple trend charts for a selected period.
- Unauthenticated or unauthorized requests to analytics **backend endpoints** are blocked.
- Google API credentials are server-side only.
- New tabs can be introduced individually without changing or destabilizing existing features.
- Each module reports its own source and freshness, with clear errors if unavailable.

## 9. Questions to answer at implementation time

- What is the GA4 property ID for `rayanfm.net` and which Google Cloud project should be used?
- Are all existing Cloudflare Worker admin routes Access-protected and authorization-checked?
- Is the current Cloudflare database D1 or another product?
- Which YouTube channel account will approve analytics OAuth, and is monetary reporting needed?
- Which Meta Business/Page permissions are approved, and what insight metrics are currently supported?
- Does Shoutstream provide SHOUTcast, Icecast, proprietary stats, or downloadable reports?

---

**Decision:** This is a **separate future-work proposal**, not a request to implement anything today. The broader technical architecture is described in `Rayan_FM_Unified_Analytics_Architecture.md`; broadcasting and copyrights are documented separately in the PDF guide.
