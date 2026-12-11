# Rayan FM Publishing Center

Implementation and operator runbook — December 11, 2026.

## Scope and release status

The first phase extends the existing Vue 3 administration dashboard at `admin.rayanfm.net/#/publishing`. It provides an editor, saved drafts, channel previews, editorial review, revision-bound approval, a schedule list, and separate delivery results for the website, Facebook Page, and Instagram professional account.

This implementation has not been deployed to production in this development session, and no live social posts have been sent. Publishing is disabled by default. Local fixture tests establish behavior; they do not establish live Meta permissions or successful production delivery.

The existing Google-only Cloudflare Access identity remains the sole authorized administrator, `rayanfm90.2@gmail.com`. Review and approval are separate actions performed by that administrator. Employee accounts, distinct reviewer roles, and multi-person approval are future work. Existing analytics and Messenger connections retain their separate credentials and behavior.

## Editorial workflow

| Post state  | Available workflow                                                        |
| ----------- | ------------------------------------------------------------------------- |
| `draft`     | Create or edit the content and selected channels, then submit for review. |
| `review`    | Review the saved version; approve it or return it to draft.               |
| `approved`  | Return to draft, or explicitly schedule the approved version.             |
| `scheduled` | Delivery jobs run when due; inspect each channel's result.                |
| `cancelled` | The eligible queued jobs were cancelled; no further delivery runs.        |

Approval does not publish content or contact Meta. Scheduling is the publishing action. The editor requires a final version-and-channel review before **Schedule publication** or **Publish now**. Publish now queues a due job; delivery still depends on the scheduler and destination.

Edits are permitted only in draft. Returning an approved post to draft invalidates its approval. Mutations carry the saved revision, and stale changes fail without replacing the current version. A scheduled post's content is immutable. Its post state remains `scheduled` after completion; delivery statuses are the authoritative publication results.

The UI labels the browser's local timezone and converts the selected datetime to an exact UTC timestamp. Schedules may be up to 180 days ahead. Cron executes in UTC; delivery is not guaranteed at an exact second. The scheduling guard requires every selected channel to be configured and the master publishing switch to be enabled.

The saved content library loads 100 records at a time. Use **Load older posts** to retrieve additional records without discarding an unsaved draft. Search, state filters, and the schedule list use the records currently loaded in the workspace. Reloading the saved list starts with the newest page.

## Delivery and recovery

| Delivery status | Meaning and operator response                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `queued`        | Waiting until the publication time and a scheduler claim.                                                                          |
| `processing`    | A worker holds the delivery lease and may be contacting the destination.                                                           |
| `waiting`       | An Instagram container exists and is still being prepared.                                                                         |
| `published`     | The website publication or destination returned a confirmed result.                                                                |
| `failed`        | A known rejection or a failure before an ambiguous publishing outcome. Resolve the cause, then explicitly retry eligible failures. |
| `uncertain`     | The destination may have accepted the post. Inspect the destination; retry is blocked.                                             |
| `cancelled`     | This eligible delivery was cancelled before publication.                                                                           |

D1 stores one delivery per post/channel, external IDs, public links, Instagram container IDs, attempt counts, safe error categories, and an audit trail. Editorial mutations, their audit entries, and job creation use transactional D1 batches with revision checks. Job claims use conditional updates and a 120-second lease. A worker interruption that leaves an expired processing lease becomes `uncertain`; it is never blindly replayed.

Provider requests have bounded response sizes and deadlines. Publishing POSTs are not automatically retried. Timeouts, network failures, server errors, malformed write responses, and other unknown outcomes require review. Confirmed external media IDs are retained even if a later permalink lookup fails.

Instagram container creation and publishing happen in separate invocations so the container ID is durable first. Processing is polled with a bounded attempt budget. An explicit retry may recreate a definitively rejected, expired, or exhausted unpublished container; it must not recreate a possibly published one. Retrying known failures leaves published and uncertain deliveries untouched.

Cancellation is allowed only while no channel is processing, published, or uncertain. It does not retract an external post. There is no uncertain-delivery reconciliation or retraction UI in this phase. Do not copy or redraft an uncertain post as a workaround: that can publish a duplicate. Establish the actual destination outcome before any further publishing action.

## Website publication and discovery

The public website is otherwise statically deployed. A JSON API alone would leave new article URLs returning the static host's 404. The CMS Worker therefore serves complete article HTML on the configured `/news` and `/news/*` routes for both website hostnames. Verify that both hostnames are proxied through Cloudflare and that these Worker routes are active before adding public links. [Cloudflare Routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)

| Address                                | Content                                                                                   |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| `https://rayanfm.net/news/`            | Published article archive with pagination.                                                |
| `https://rayanfm.net/news/{slug}/`     | Permanent article HTML, canonical URL, metadata, Open Graph, and Article structured data. |
| `https://rayanfm.net/news/rss.xml`     | The latest 100 published articles.                                                        |
| `https://rayanfm.net/news/sitemap.xml` | Sitemap index covering the paged article sitemaps.                                        |
| `/api/public/publications`             | Published website records only; this is not the draft or delivery administration API.     |

The website `robots.txt` references the news sitemap alongside the existing sitemap. Article slugs are unique lowercase ASCII words separated by hyphens. Published article text is escaped rather than interpreted as HTML. Drafts, editorial approvals, captions, audit records, credentials, and unpublished social-only posts are not returned by the public article queries. A website delivery must be published before its Facebook website link is distributed.

## Configuration and Meta authorization

These are server-side Worker settings in `deployment/cms/wrangler.jsonc`, not browser `VITE_` variables:

| Setting                         | Initial value or requirement                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------ |
| `CMS_PUBLISHING_ENABLED`        | `"false"`; deliberately set to `"true"` only when ready to permit scheduling and delivery. |
| `META_PUBLISHING_APPROVED`      | `"false"`; enable only after verifying the separate Facebook publishing authorization.     |
| `INSTAGRAM_PUBLISHING_APPROVED` | `"false"`; enable only after verifying the separate Instagram publishing authorization.    |
| `META_GRAPH_VERSION`            | Pinned `v27.0`.                                                                            |
| `META_PAGE_ID`                  | Pinned Rayan FM Page `160133870515753`.                                                    |
| `INSTAGRAM_ACCOUNT_ID`          | Pinned Rayan FM professional account `17841471030277687`.                                  |

Facebook publishing uses a separate Worker secret, `META_PUBLISHING_PAGE_ACCESS_TOKEN`; Instagram publishing uses `INSTAGRAM_PUBLISHING_ACCESS_TOKEN`. The analytics secrets `META_PAGE_ACCESS_TOKEN` and `INSTAGRAM_ACCESS_TOKEN` do not activate publishing. Configuration status is not proof that Meta has granted publishing access.

For Facebook, verify the real Page access token, the Page's content-creation task, and current `pages_manage_posts`, `pages_read_engagement`, and `pages_show_list` requirements. The adapter supports text/link posts through `/feed` and one-image posts through `/photos`. [Page Feed](https://developers.facebook.com/docs/graph-api/reference/page/feed/), [Page Photos](https://developers.facebook.com/docs/graph-api/reference/page/photos/)

For Instagram, verify the Facebook Login publishing credential, the Page-to-professional-account link, `instagram_basic`, `instagram_content_publish`, applicable Page read grants, and any additional account/app requirements. Meta's publishing guide and individual endpoint references currently differ on some token and quota details; validate the actual account's supported credential and grants rather than substituting the existing analytics token. App Review, access level, Page Publishing Authorization, or other Meta prerequisites may apply. [Content Publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing), [Media Publish requirements](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media_publish)

When an authorized operator provisions the credentials, use Wrangler's private secret prompt; never put token values in source, shell arguments, chat, screenshots, logs, or browser storage:

```sh
npx wrangler secret put META_PUBLISHING_PAGE_ACCESS_TOKEN --config deployment/cms/wrangler.jsonc
npx wrangler secret put INSTAGRAM_PUBLISHING_ACCESS_TOKEN --config deployment/cms/wrangler.jsonc
```

The provider checks the pinned Facebook Page identity or Instagram Page link/account identity through read-only API requests before the corresponding job's write. These checks do not replace prior permission verification. Tokens are provisioned manually; no new OAuth connection UI, automatic credential renewal, or app-approval flow is implemented.

## Media preparation

The editor can upload a publication image or reference an existing public station `/media/` URL on `rayanfm.net`, `www.rayanfm.net`, or `admin.rayanfm.net`, without query strings or fragments. The publication-specific image helper accepts JPEG, PNG and WebP sources up to 20 MiB, preserves their aspect ratio, and produces a JPEG no wider than 1,440 pixels and no larger than 768 KiB. It requires a source width of at least 320 pixels and an aspect ratio between 4:5 and 1.91:1; unsuitable shapes must be cropped before upload. Transparent source areas become white. The existing authenticated multipart `/api/admin/media` endpoint stores the JPEG in D1. This is an image-upload facility, rather than a searchable media library. No R2 bucket is created.

Instagram's first-phase adapter supports one JPEG image. A manually entered `.jpg` or `.jpeg` URL does not prove that the bytes meet Meta's image requirements or are reachable anonymously by Meta. Verify referenced images before approval; Meta can still reject an unsuitable or inaccessible image. The publication uploader has its own JPEG preparation helper; the existing staff-photo optimizer continues to produce WebP. [Instagram media requirements](https://developers.facebook.com/documentation/instagram-platform/content-publishing)

## Verification and conditional deployment

Local verification covered the new workflow and provider fixtures, the existing CMS/public-site regressions, type checks, lint, production builds, and a Worker deployment dry run. The additive schema was applied successfully to the local Cloudflare D1 database. An isolated Chrome check at 1,440- and 390-pixel viewport widths completed draft → review → approval → explicit publish → local delivery → article HTTP 200, without horizontal overflow or JavaScript errors. It used a test administrator identity and an in-memory database; it made no external publishing requests and does not establish production Access or Meta authorization.

Run the local checks before any production migration or deployment:

```sh
node --test tests/integration/cms/publishing*.test.mjs
npm run test:cms:ui
npm run type-check
npm run lint:check
npm run cms:d1:migrate:local
npm run cms:worker:build
npm run build:static
npm run test:seo
```

Migration `0013_publishing.sql` adds `cms_publishing_posts`, `cms_publishing_deliveries`, and `cms_publishing_audit` to the existing CMS database. It does not alter the analytics or Messenger stores. D1 batches commit their statements together; do not replace them with unsupported explicit transaction statements. [D1 database API](https://developers.cloudflare.com/d1/worker-api/d1-database/)

For an authorized production release, keep all three publishing flags false, apply the remote migration, and deploy the CMS before deploying the public website's new navigation and robots entry:

```sh
npm run cms:d1:migrate:remote
npm run cms:deploy
```

Verify Access protection, draft privacy, `/news/` HTML, unknown-article 404s, RSS, and sitemap responses on the actual hostnames. Then release the public website through its existing deployment process. Keep publishing disabled throughout these deployment checks. The minute cron runs publishing; the existing 15-minute comments/history work retains its separate cadence. New Cron Trigger changes can take time to propagate. [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

For a website-only launch, an operator can deliberately enable `CMS_PUBLISHING_ENABLED` while leaving both Meta approval flags false. Review the schedule list before enabling: due jobs may run once the switch is active. Publish only deliberately approved website content, verify its permanent URL, and establish real social authorization before enabling a Meta channel. A controlled live social delivery check is a separate publishing action, not part of fixture testing.

To stop new scheduling and future scheduler claims, set `CMS_PUBLISHING_ENABLED` back to `"false"` and deploy the Worker configuration. This does not cancel an invocation already in progress, retract published content, or remove existing queued jobs. Review those jobs before re-enabling. There is no exact-once delivery guarantee across D1 and an external social API; uncertain outcomes are retained for investigation.

## Later phases

This release uses D1-backed jobs and Cron, not Cloudflare Queues. Dedicated R2 media storage, team roles, video processing/distribution, expanded OAuth lifecycle handling, a unified publishing-performance model, and AI-assisted production remain future phases. Existing analytics modules are available separately; they are not newly unified by this module. Any AI-generated publication should still pass the editorial approval workflow.

Official developer references above were reviewed on December 11, 2026. Recheck provider requirements before changing API versions or adding media types and platforms.
