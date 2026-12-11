# Rayan FM Publishing Center

Implementation and operator runbook — December 11, 2026.

## Scope and release status

The first phase extends the existing Vue 3 administration dashboard at `admin.rayanfm.net/#/publishing`. It provides an editor, saved drafts, channel previews, editorial review, revision-bound approval, a schedule list, and separate delivery results for the website, Facebook Page, and Instagram professional account.

The Publishing Center and branded news pages are deployed to production. Website publishing is enabled after review and approval. Facebook and Instagram publishing remain disabled until their separate authorization is completed. Local fixture tests do not establish live Meta permissions or successful social delivery.

The fixed-date automatic-removal extension is deployed. Migration `0014_publication_expiry.sql` was applied to the existing production database, and the release preflight verified all 14 migrations and the required schema before deployment. Live CMS checks show website removal available; Facebook and Instagram removal remain setup-required. The deployment assigns no expiry to existing content.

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

Content edits are permitted only in draft. Returning an approved post to draft invalidates its approval. Mutations carry the saved revision, and stale changes fail without replacing the current version. A scheduled post's content is immutable; its separate removal setting can be changed through the explicit expiry action described below. Its post state remains `scheduled` after completion; delivery and removal statuses are the authoritative results.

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

Cancellation is allowed only while no channel is processing, published, or uncertain. It does not retract an external post. Automatic removal has its own workflow below; uncertain-delivery reconciliation remains manual. Do not copy or redraft an uncertain post as a workaround: that can publish a duplicate. Establish the actual destination outcome before any further publishing action.

## Automatic removal at a fixed date and time

Automatic removal is optional and uses one fixed deadline, `removeAt`, rather than a duration after each channel publishes. The browser displays the device's timezone and saves the chosen instant in UTC. Every selected channel uses that same deadline, even if its publication was delayed. Leave the setting blank for no expiry. Existing posts receive `removeAt = null` during migration and never acquire an automatic deadline unless an administrator explicitly adds one.

For a new draft, choose the removal datetime before saving and reviewing the version. The deadline must be in the future, within 365 days, and later than its scheduled publication time. It forms part of the saved draft and approval review. Scheduling with a deadline requires automatic removal to be enabled and configured for every selected channel; social publishing with a deadline is blocked until the corresponding deletion authorization has been verified and explicitly enabled.

For an already scheduled or published post, use the separate removal-date action. It sends the saved revision and `removeAt` to `POST /api/admin/publishing/posts/{id}/expiry`; it does not edit the article, rerun publishing, or create duplicate social posts. Before the deadline, an eligible removal date can be changed or cleared. Changes are locked during an active publishing request, after the deadline, while removal is processing, after removal succeeds, or when its outcome is uncertain. Clearing an eligible future date cancels its pending removal jobs.

Website visibility is checked against the deadline on every public read, independently of Cron execution. At the deadline the article leaves the archive, RSS, public records and sitemap. Its article address returns HTTP **410 Gone** with `noindex`, rather than revealing the article or redirecting to another story. Disabling the cleanup switch does not make an expired website article public again. The private CMS article, delivery receipts, audit history and shared media files are retained; this feature withdraws publications rather than purging the station's records or image library.

Publication jobs still queued or preparing an Instagram container at the deadline are cancelled instead of posting late. The publishing adapter checks the deadline again immediately before each Facebook or Instagram publishing POST, including after account-identity and container-status reads. A request already sent before the deadline can still finish afterward; its stored result enters the independent removal workflow. Social deletion is processed by the minute scheduler and may occur later than the chosen time because of provider availability, authorization or workload.

The `cms_publishing_removals` outbox tracks removal separately from the original `published` delivery result:

| Removal status | Meaning and action |
| --- | --- |
| `none` | No removal job exists for this delivery. |
| `pending` | Waiting until its fixed deadline and a scheduler claim. |
| `processing` | A worker holds the removal lease and may have sent the request. |
| `removed` | Website withdrawal is recorded, or the external API returned explicit deletion success. |
| `failed` | A known rejection or safe failure needs correction; an explicit retry can requeue eligible failures. |
| `manual_required` | Automatic removal is unsupported, unconfigured or cannot target a confirmed publication; inspect the platform. |
| `uncertain` | Removal may have happened. Inspect the platform; automatic retry is blocked. |
| `cancelled` | An eligible future removal was cancelled or replaced. |

Removal claims use conditional updates and a 120-second lease. An interrupted social removal becomes `uncertain`; it is not automatically replayed. Only confirmed published delivery IDs are deletion targets, and their account ownership is checked before a DELETE. A valid explicit `success: true` response is required; a 404 or Meta code 100 is not proof that the publication was erased. Network failures, timeouts, malformed results and other ambiguous DELETE outcomes remain uncertain. **Retry failed removals** is a separate explicit action and never republishes content or retries uncertain removals. Removing a Facebook Page post does not promise erasure of its underlying photo asset or other copies.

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

| Setting                         | Current value or requirement                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------ |
| `CMS_PUBLISHING_ENABLED`        | `"true"`; website scheduling and delivery are enabled. Set to `"false"` to stop future claims. |
| `CMS_EXPIRY_ENABLED`            | `"true"` in the removal extension; enables future removal claims independently of the publishing switch. |
| `META_PUBLISHING_APPROVED`      | `"false"`; enable only after verifying the separate Facebook publishing authorization.     |
| `INSTAGRAM_PUBLISHING_APPROVED` | `"false"`; enable only after verifying the separate Instagram publishing authorization.    |
| `META_DELETION_APPROVED`        | `"false"`; enable only after verifying Page-post deletion capability for the actual app and credential. |
| `INSTAGRAM_DELETION_APPROVED`   | `"false"`; enable only after verifying the separate Instagram deletion credential and grants. |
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

### Deletion authorization

Facebook removal uses the separately authorized Page publishing credential plus `META_DELETION_APPROVED`. The Pages guide documents `DELETE /{page_post_id}`, while the Page Post reference states that API deletion is available only to selected developers. Verify the app's real capability before enabling automatic removal; a publishing grant alone is insufficient evidence. [Pages deletion guide](https://developers.facebook.com/documentation/pages-api/posts#delete-a-post), [Page Post restrictions](https://developers.facebook.com/docs/graph-api/reference/page-post/)

Instagram deletion uses Facebook Login with a separate Facebook User credential in `INSTAGRAM_DELETION_ACCESS_TOKEN`, the `instagram_basic` and `instagram_manage_contents` grants, access to the owning professional account's linked Page, and `INSTAGRAM_DELETION_APPROVED`. There is no fallback to the analytics or Instagram publishing token. The current endpoint supports non-ad posts, Stories, Reels and entire carousels; it cannot remove an individual carousel child. The adapter verifies the pinned account and media owner and rejects ads or unknown media products. [Instagram deletion requirements](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media#delete), [Permissions reference](https://developers.facebook.com/documentation/development/permissions/)

Provision the approved deletion credential privately through Wrangler, without putting its value in the command:

```sh
npx wrangler secret put INSTAGRAM_DELETION_ACCESS_TOKEN --config deployment/cms/wrangler.jsonc
```

The deletion flags are configuration gates, not live proof of permission. This extension does not establish that the existing Meta app has completed the required authorization or that any live social deletion has succeeded. Recheck the actual grants, pinned assets and token lifecycle before enabling a social channel with a removal deadline.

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

Migration `0013_publishing.sql` adds `cms_publishing_posts`, `cms_publishing_deliveries`, and `cms_publishing_audit` to the existing CMS database. The additive `0014_publication_expiry.sql` adds nullable `cms_publishing_posts.remove_at` and `cms_publishing_removals`. Existing posts retain no deadline, and neither migration purges content or alters the analytics or Messenger stores. D1 batches commit their statements together; do not replace them with unsupported explicit transaction statements. [D1 database API](https://developers.cloudflare.com/d1/worker-api/d1-database/)

For an initial production launch, keep publishing disabled and both Meta publishing/deletion approvals false, apply the remote migrations, and deploy the CMS before the public website's new navigation and robots entry. For the removal extension upgrade, apply `0014_publication_expiry.sql` before deploying the Worker that reads its new column and table; preserve existing article records and reviewed authorization settings:

```sh
npm run cms:d1:migrate:remote
npm run cms:deploy
```

`cms:deploy` builds the CMS and runs a read-only production preflight before deployment. The removal extension extends that preflight to verify the fixed account/Worker/database identity, every local migration including `0014` against remote history, and all required columns in all four publishing tables, including `remove_at`. Pending migrations, unexpected remote migrations, and incomplete schema block deployment. The release command never applies migrations or resets storage automatically.

Verify Access protection, draft privacy, `/news/` HTML, unknown-article 404s, RSS, and sitemap responses on the actual hostnames. Then release the public website through its existing deployment process. Keep publishing disabled throughout initial deployment checks. For the removal extension, also verify the schema/status response, that old posts have no deadline, and a deliberately approved website-only deadline through publication, expiry and HTTP 410 without changing unrelated posts. The minute cron runs publishing and independent removal; the existing 15-minute comments/history work retains its separate cadence. New Cron Trigger changes can take time to propagate. [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

## Production repair — December 11, 2026

The first production Worker update was running before migration `0013_publishing.sql` had been applied remotely. Missing tables caused both saved-post requests and the public news archive to return HTTP 503. The reviewed additive migration was applied to the existing CMS database; all 13 migrations and the required publishing columns were verified before deploying the repair. Existing content and media were preserved.

Live checks confirmed that the authenticated CMS can load and save the article draft, and that a subsequent owner-approved website publication reaches its permanent article URL. The archive, RSS and sitemap recover successfully, while unknown article URLs retain HTTP 404 and `noindex`. The public shell now matches the main site's logo, blue/orange branding, Cairo typography, Arabic navigation and footer. English changes interface labels; it does not translate article content. Standalone phone numbers and URLs retain left-to-right order within Arabic articles.

Publishing status now probes the actual schema and disables delivery when storage is not ready. Missing setup and temporary storage failures have distinct safe messages. The editor retains channel readiness and the current draft when saved-content reads fail. These checks complement the release preflight; no request creates tables or applies a migration automatically.

For a website-only launch, an operator can deliberately enable `CMS_PUBLISHING_ENABLED` while leaving both Meta approval flags false. Review the schedule list before enabling: due jobs may run once the switch is active. Publish only deliberately approved website content, verify its permanent URL, and establish real social authorization before enabling a Meta channel. A controlled live social delivery check is a separate publishing action, not part of fixture testing.

To stop new scheduling and future scheduler claims, set `CMS_PUBLISHING_ENABLED` back to `"false"` and deploy the Worker configuration. This does not cancel an invocation already in progress, retract published content, or remove existing queued jobs. Review those jobs before re-enabling. There is no exact-once delivery guarantee across D1 and an external social API; uncertain outcomes are retained for investigation.

Removal has a separate switch: `CMS_EXPIRY_ENABLED = "true"` continues processing due removals even while publishing is disabled. Setting it to `"false"` stops future removal claims after deployment, but does not cancel an in-flight DELETE, restore an expired website article, or erase stored deadlines. Review due removal jobs before re-enabling it.

The expiry release passed 427 backend integration tests, 369 CMS UI tests, type checks, lint and the Worker build. Clock-driven HTTP tests verified article HTTP 410 and removal from the archive, RSS and sitemap at the exact deadline before cleanup runs, while preserving editorial history and shared media. Production checks verified the new controls, schema readiness and healthy public news/feed responses. No existing publication was given a deadline or deleted as a deployment test.

Publishing and removal each process up to three jobs per minute invocation. Stale-lease recovery is batched so the combined worst-case fixture stays within 50 D1 queries. The separate 15-minute reporting invocation does not repeat publishing or removal work. Website visibility checks enforce the deadline directly; external deletion can wait for a scheduler claim or provider response.

## Later phases

This release uses D1-backed jobs and Cron, not Cloudflare Queues. Dedicated R2 media storage, team roles, video processing/distribution, expanded OAuth lifecycle handling, a unified publishing-performance model, and AI-assisted production remain future phases. Existing analytics modules are available separately; they are not newly unified by this module. Any AI-generated publication should still pass the editorial approval workflow.

Official developer references above were reviewed on December 11, 2026. Recheck provider requirements before changing API versions or adding media types and platforms.
