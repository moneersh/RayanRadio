# Rayan FM Publishing Center

Implementation and operator runbook — December 11, 2026.

The [Newsroom extension](NEWSROOM.md) makes `#/publishing` the bilingual staff portal with category-scoped roles, editor consent, revision feedback, owner approval and email notifications. Its access model supersedes the owner-only publishing examples below after migration `0024_newsroom.sql` and the documented activation steps. Existing delivery, expiry, translation and duplicate-prevention rules below remain in force.

## Scope and release status

The first phase extends the existing Vue 3 administration dashboard at `admin.rayanfm.net/#/publishing`. It provides an editor, saved drafts, channel previews, editorial review, revision-bound approval, a schedule list, and separate delivery results for the website, Facebook Page, and Instagram professional account.

The Publishing Center and branded news pages are deployed to production. Website publishing is enabled after review and approval. Facebook and Instagram publishing remain disabled until their separate authorization is completed. Local fixture tests do not establish live Meta permissions or successful social delivery.

The fixed-date automatic-removal extension is deployed. Migration `0014_publication_expiry.sql` was applied to the existing production database, and the release preflight verified all 14 migrations and the required schema before deployment. Live CMS checks show website removal available; Facebook and Instagram removal remain setup-required. The deployment assigns no expiry to existing content.

Cancelled-post reuse, the recoverable Deleted library, and clearer removal-status refresh are deployed. Migration `0015_publication_archive.sql` was applied to production before release; the preflight verified all 15 migrations and the required schema. Live CMS checks confirm the cancelled-post controls and the future-removal label. No existing publication was returned, deleted or rescheduled as a deployment test.

The **Unpublish** workflow for published posts is deployed. It uses the existing removal outbox and delivery history, with no additional migration. The release preflight verified the production database, all 15 migrations and the required schema. Automated workflow tests and live asset/access checks passed; the final native-browser control check was limited by automation timeouts, as recorded below.

Optional clickable links in article bodies and the **Add link** editor are deployed. The release uses the existing schema, and live HTML checks confirm clickable links in an existing published article. Existing content was not rewritten or republished.

The existing Google-only Cloudflare Access identity remains the sole authorized administrator, `rayanfm90.2@gmail.com`. Review and approval are separate actions performed by that administrator. Employee accounts, distinct reviewer roles, and multi-person approval are future work. Existing analytics and Messenger connections retain their separate credentials and behavior.

The refreshed news presentation, large homepage news feature and additional search-discovery support are deployed. Live checks verified the larger archive layout, both homepage language versions, the news entry in the main sitemap, and crawlable public photo responses. Google accepted the news archive indexing request after a successful live URL test; that is not a claim that it has already appeared in search results.

Automatic Arabic/English article translation is deployed with migration `0016_publication_translations.sql`. Both translation directions passed live model checks. All five previously published Arabic articles now have current English versions, alongside the administrator's newly published bilingual article. Live checks confirmed both article languages, localized archives and feeds, and bilingual sitemap entries while preserving the original publications.

Automatic search discovery is deployed with migration `0017_publication_discovery.sql`. Published articles enter the already registered live news sitemap immediately. The existing fifteen-minute reporting schedule checks and announces changed Arabic and English feeds to Google's WebSub hub. Both initial announcements were accepted and unchanged feeds were deduplicated. This automates discovery; Google still decides actual crawling and indexing.

## Editorial workflow

| Post state  | Available workflow                                                        |
| ----------- | ------------------------------------------------------------------------- |
| `draft`     | Create or edit the content and selected channels, then submit for review. |
| `review`    | Review the saved version; approve it or return it to draft.               |
| `approved`  | Return to draft, or explicitly schedule the approved version.             |
| `scheduled` | Delivery jobs run when due; inspect each channel's result.                |
| `cancelled` | Delivery stopped. Eligible stopped versions can return to draft or move to the recoverable Deleted library. |

Approval does not publish content or contact Meta. Scheduling is the publishing action. The editor requires a final version-and-channel review before **Schedule publication** or **Publish now**. Publish now queues a due job; delivery still depends on the scheduler and destination.

**Schedule publication** uses the selected future time; the suggested time starts ten minutes ahead. A queued delivery before that time is waiting for its schedule, rather than waiting for editorial approval. The editor shows the exact publication time prominently and distinguishes any outstanding owner approval. After the time arrives, it waits for destination confirmation; use **Refresh results** to retrieve the current delivery result. Choose **Publish now** during final review when no future delay is intended.

Content edits are permitted only in draft. Returning an approved post to draft invalidates its approval. Mutations carry the saved revision, and stale changes fail without replacing the current version. A scheduled post's content is immutable; its separate removal setting can be changed through the explicit expiry action described below. Its post state remains `scheduled` after completion; delivery and removal statuses are the authoritative results.

The UI displays and accepts As-Suwayda time (السويداء, using `Asia/Damascus`) regardless of the browser's timezone, and converts the selected datetime to an exact UTC timestamp. Schedules may be up to 180 days ahead. Cron executes in UTC; delivery is not guaranteed at an exact second. The scheduling guard requires every selected channel to be configured and the master publishing switch to be enabled.

The saved content library loads 100 records at a time. Selecting an article closes the library and brings its editor into view. Selecting the current article again keeps any unsaved changes. Use **Load older posts** to retrieve additional records without discarding an unsaved draft. Search, state filters, and the schedule list use the records currently loaded in the workspace. Reloading the saved list starts with the newest page.

### Article editing and live preview

**Article text** opens in **Visual editor**, where formatting and inserted images/videos appear directly while editing. Select text or place the cursor in a block, then use the toolbar to toggle bold, italic, headings, lists or quotes. Active buttons show the current formatting; **Undo** and **Redo** reverse or restore edits in the visual editor. Ctrl/Cmd+B, I and K provide bold, italic and Add link shortcuts. **Preview article** opens the channel preview; **Back to article text** returns to editing.

Choose **Markdown source** to paste or edit Markdown directly. Opening a draft or switching modes leaves its source unchanged until an actual content edit. The website preview and published Arabic/English article share the same safe Markdown rules, including strikethrough, dividers and code. The **Title** field supplies the public page's H1; use H2/H3 or `## Section heading` and `### Subheading` in the body. Public headings fit H2–H6 without skipped levels. **Check formatting** reports line-specific suggestions without changing the source, and the guide lists supported syntax. The existing 20,000-character source limit still applies; translated bodies may be longer.

Select words in **Article text**, choose **Add link**, enter the URL and choose **Insert link**. Selected text fills the optional label; leave it blank to display the full URL. With no selection, insertion uses the current cursor. Insertion updates the local draft only: save it and complete the normal review, approval and publication workflow. Published content must return to draft through its existing confirmed-withdrawal workflow before editing.

Complete HTTP or HTTPS URLs also become clickable. The editor stores readable labels using `[label](https://example.com/path)`. For example, `Read [our programme guide](https://rayanfm.net/programs/)` displays the words “our programme guide” as a link. Website links open in a separate tab with `noopener noreferrer`, and Arabic labels are isolated from surrounding URL direction.

Use **Add image** to upload an image or enter its HTTPS URL, then choose **Insert image**. **Add video** accepts YouTube, Vimeo or a direct HTTPS MP4, WebM or Ogg video URL; **Insert video** embeds it at the selected position. Article media is separate from the featured image. Supported images and videos render in the editor, website preview and published article. Destination checks still apply: raw HTML stays inert, code/text are escaped, and invalid or unsupported source references stay readable as literal text. Review media and link destinations before approving publication. Translation preserves media URLs, Markdown syntax and literal code while translating editorial words.

Titles, summaries and explicit platform captions retain their existing plain-string behavior. When no explicit Facebook or Instagram caption and no summary is supplied, the body-based caption removes Markdown formatting and converts valid named links and media references to readable labels with their URLs. Review, scheduling and the provider all validate the same converted text against the existing 5,000-character Facebook and 2,200-character Instagram limits. An explicit caption or summary is not rewritten by this conversion. Visual editing does not change the save, review, approval or publication workflow.

### Reuse or delete a cancelled version

For an eligible cancelled version, **Return to draft** retains the same post ID and content, clears the previous approval and scheduled publication time, and requires a new review, approval and explicit schedule. The existing removal-date setting remains visible rather than silently changing; clear or update it if the old deadline has passed. This also covers a scheduled version whose deliveries were all automatically cancelled before publication.

For a never-published version, reuse is permitted only when all delivery jobs are cancelled, no channel has an external publication receipt, no job is in flight or uncertain, and no removal job exists. The Unpublish workflow additionally allows reuse of a previously published version after every published channel has a confirmed `removed` result and every other delivery is cancelled. Live, failed, manually required or uncertain removals do not satisfy that condition.

Before removing stopped jobs from the active queue, the same atomic operation snapshots them in `cms_publishing_delivery_history`, retaining original delivery IDs and attempt details. In the Unpublish extension, the snapshot also includes each associated removal receipt before the removal and active delivery rows are deleted. The audit record therefore retains publication and removal outcomes. This is delivery/removal history, rather than complete versioned copies of the article text. A later approved schedule creates fresh delivery IDs and Instagram containers; it does not reuse the previous attempt or discard its receipts.

The Delete action is recoverable removal from the active content library. It sets `post.deleted_at` and moves an eligible stopped version to **Deleted**; it does not purge the article, audit trail, delivery history or media. Posts that are still live, uncertain or in flight cannot be deleted this way. Previously published versions must first complete Unpublish with confirmed removal on every published channel. Open **Deleted** and choose **Restore** to recover the same record in `cancelled` state. Restore never queues publication. Return the restored version to draft, review its content and dates, and complete approval and scheduling again if publication is intended.

### Unpublish a published version

**Unpublish** is a separate, explicit action on a saved published version. It sends the saved revision to `POST /api/admin/publishing/posts/{id}/unpublish`; it does not edit the article or return it directly to draft. The server brings removal forward to now without extending a deadline that is already due, immediately hides the website article from fresh public reads, cancels remaining queued, waiting and known-failed deliveries, and queues removal for published channels that are not already confirmed removed. Already removed channels are not deleted again. Repeating an already pending withdrawal does not reset its deadline, attempts or queue.

The action requires configured removal capability for each published channel that still needs it. Website removal is available in the current station configuration; Facebook and Instagram still require their separate deletion authorization. Any publishing request or removal that is processing or uncertain blocks the action. A revision check and current delivery/removal-state guards protect the operation against a simultaneous scheduler claim; checking the post revision alone is insufficient because background jobs update their own rows.

After the action, the website returns HTTP 410 with `noindex` and the article leaves the archive, RSS and sitemap. Social removal runs through the existing outbox, so Unpublish does not claim that an external post disappeared immediately. Watch the separate removal results. Resolve known failures through the explicit retry workflow; a missing post response is not deletion confirmation, and uncertain outcomes require investigation. Return to draft and Delete remain unavailable until every published channel is confirmed removed and the remaining deliveries are cancelled.

Once removal is complete, **Return to draft** keeps the post ID, clears approval and the prior publication time, and archives the delivery/removal receipts before clearing the active jobs. It does not republish. The removal-date setting remains explicit; Unpublish set it to the time of withdrawal, so clear it or choose a valid future date before saving and approving the next version. Review and approve the edited content, then explicitly schedule a new delivery cycle. Alternatively, move the safely stopped post to Deleted and restore it later without queueing anything.

Unpublish withdraws public publication, not shared media or all cached copies. Article responses require revalidation and withdrawal responses use `no-store`; a newly requested page reflects the current visibility state. An article already open on a listener's screen is not remotely erased. Images remain in the shared media library. After return-to-draft archives the active website receipt, the old article address can return 404 until a newly approved version is published; it is not a permanent 410 tombstone.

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

Automatic removal is optional and uses one fixed deadline, `removeAt`, rather than a duration after each channel publishes. The browser displays As-Suwayda time (السويداء, using `Asia/Damascus`) and saves the chosen instant in UTC. Every selected channel uses that same deadline, even if its publication was delayed. Leave the setting blank for no expiry. Existing posts receive `removeAt = null` during migration and never acquire an automatic deadline unless an administrator explicitly adds one.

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

The UI distinguishes the two meanings of a stored `pending` removal: **Scheduled** means the chosen datetime is still in the future; **Awaiting cleanup** means its deadline has passed and a scheduler claim is pending. A future scheduled removal is not a failed or overdue deletion. The full date and time in As-Suwayda determine which case applies; tomorrow's deadline remains scheduled even when its clock time resembles today's.

While the Publishing Center is active and visible, it checks pending results every 30 seconds. Background refresh pauses while a request is busy or the editor has unsaved changes, and stops when the section is inactive. This protects the current draft. Delivery and removal results remain separate; use **Refresh results** after saving or discarding changes if a fresh server result is needed. Dashboard refresh does not perform deletion or replace the scheduler.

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

The website `robots.txt` references the news sitemap alongside the existing sitemap. Article slugs are unique lowercase ASCII words separated by hyphens. Published article bodies use the shared safe Markdown renderer; raw HTML remains escaped. Drafts, editorial approvals, captions, audit records, credentials, and unpublished social-only posts are not returned by the public article queries. A website delivery must be published before its Facebook website link is distributed.

### News presentation, homepage and search discovery

The homepage features a large, bilingual news section directly after its radio introduction. Its existing station-owned studio image is 1,200 × 675 pixels, with native dimensions declared to reserve space while it loads. The feature links to the server-rendered news archive through ordinary crawlable HTML anchors: `/news/` for Arabic and `/news/?lang=en` for English. It is an evergreen introduction to the newsroom, not a saved copy of a particular article or an automatically claimed latest story.

Keeping individual posts out of the static homepage avoids stale titles and image links after a post expires, is unpublished or moves back to draft. The live archive remains the source of currently visible publications. The news archive and article layouts use larger images and responsive presentation; existing published artwork is retained rather than replaced with low-resolution logo thumbnails.

Search discovery combines the homepage links, the canonical news archive entry in the main sitemap, the separate paged article sitemap, and indexable server-rendered article HTML. Published pages permit large image previews and expose sharing metadata using an approved article image, with the station's landscape preview asset as the fallback. Private APIs and unavailable/withdrawn articles retain their separate indexing restrictions.

Public media must be crawlable as well as publicly downloadable. The public image response must not inherit the administration API's `X-Robots-Tag: noindex` directive; that directive can exclude an image from Google Search. Public media keeps its immutable cache policy, so replacing an image requires a new media key rather than overwriting bytes at the same URL. [Google image-indexing controls](https://developers.google.com/search/docs/crawling-indexing/prevent-images-on-your-page)

Large source images and preview permissions improve eligibility; they do not guarantee indexing, ranking, Discover inclusion or the thumbnail Google selects. The five published image records inspected before this redesign were genuine 1,254 × 1,254 JPEGs, so their native width already supports a large presentation. Preserve the readability of square promotional artwork when choosing a displayed crop. Changes to crawler directives take effect when crawlers fetch the updated responses. [Google preview controls](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag)

### Automatic announcements to Google

Every confirmed website publication immediately enters the live archive, RSS feeds and paged sitemap. Keep `https://rayanfm.net/news/sitemap.xml` registered in Search Console: future articles join that submitted sitemap without manually submitting each address or rebuilding the website. Current Arabic and English versions are included; drafts and future scheduled deliveries remain private.

Regenerating an already-visible translation updates public search freshness only when its visible content changes. The saved public-change audit time flows to sitemap `lastmod`, article `dateModified` and RSS `atom:updated`; title/summary-preserving body corrections therefore trigger feed announcements too. Publication dates and existing website/social delivery receipts stay unchanged, and identical translation output does not create a false update date.

The existing fifteen-minute reporting job checks the two public RSS feeds and announces changed feeds to Google's WebSub hub. This is a supported discovery mechanism for ordinary articles. Google recommends RSS/WebSub alongside sitemap submission; its separate Indexing API is restricted to qualifying job and live-video pages. An accepted feed notification is not a request-indexing confirmation or evidence that an article is indexed. Google decides when to crawl and whether to include a page in search. [Google sitemap and WebSub guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap), [Indexing API eligibility](https://developers.google.com/search/apis/indexing-api/v3/quickstart).

Both RSS feeds advertise their canonical self address and `https://pubsubhubbub.appspot.com/` as their hub. The notifier sends only those fixed public feed addresses to that Google endpoint. It sends no private draft content, credentials or administrator session data. Successful hub responses are recorded per language in `cms_publishing_discovery`; unchanged feeds are not announced again. Conditional leases prevent overlapping runs, failures retain retry/backoff state, and the next run reads the current feed rather than replaying a stale article snapshot. Publishing, automatic removal and translation keep their separate workflows. [Google hub publisher protocol](https://pubsubhubbub.appspot.com/).

`CMS_SEARCH_DISCOVERY_ENABLED` controls outbound announcements. It shares the existing `*/15 * * * *` reporting trigger, preserving minute publication/removal capacity and avoiding an additional paid-plan cron slot. The combined reporting and discovery workload is tested against the account’s D1 query limit. Disabling announcements leaves the public sitemap and feeds available to Google. Expiry and Unpublish still remove an article from all public discovery responses directly; the notifier observes the changed feed on a later run. Inspect Search Console's actual indexing report or URL Inspection to determine a URL's Google status; hub receipts alone cannot answer that question.

The same trigger also runs an independent Programs/Careers notifier for the two root-level `/content-updates.xml` language feeds. Its receipts use `cms_content_discovery`; it does not replace or reset the News receipts. See [all CMS discovery](SEO.md#automatic-cms-discovery-for-programs-news-and-careers).

## Automatic Arabic and English article versions

Write the title, summary, article and author in Arabic or English. The editor detects the dominant editorial language while excluding destinations, contact strings and common station/platform branding. **Save draft** retains those source fields and automatically prepares the opposite website language. It stores the translation with a SHA-256 fingerprint of the exact source. Changes to source text generate a new translation; image, slug, channel and removal-date changes can reuse a current one.

Use the website preview's **العربية** and **English** tabs to review both versions. Normal review, approval and scheduling require a current translation; there is no second approval action. A failed AI response still saves the original as a draft and provides **Retry translation**. Retrying a version already in review or approved returns it to draft and clears approval. Unknown or evenly mixed source scripts require clearer Arabic or English source text before review. Social captions and their original-language fallback stay as authored.

After automatic translation finishes, the language buttons above the article fields switch between the original and its translated version. Choose **English · Translation** for an Arabic original, correct the English title, summary, article text or author, then choose **Save draft**. English originals have an editable Arabic translation instead. The translated body supports Markdown formatting and preview, and the website preview shows unsaved corrections. Writers and managers use the same editing permissions, revision checks and review process as for the original. Published versions follow the existing return-to-draft workflow before content editing.

Saving a correction keeps the original text and social captions, and does not call AI. Later image, slug, channel or removal-date edits retain that correction. Source-text changes require saving the original and generating its new translation before further corrections; **Discard translation edits** clears only unsaved translated changes when resolving edits to both versions. Translation changes participate in unsaved-draft protection and revision-conflict handling. The existing post-update endpoint accepts an optional `translation` object containing only `language`, `title`, `summary`, `body` and `author`, for the current translated version and unchanged source. No database migration is required.

Translation uses the existing Workers AI binding and station model, with bounded parallel chunks and complete-result validation. Each model call has a 120-second limit, and the complete translation has a 180-second deadline. Save and translation requests allow 210 seconds for session, translation and storage; other editorial mutations retain their 20-second deadline. Keep the editor open while it prepares the other language, which can take up to three minutes. URLs, named-link destinations, phone numbers, email addresses, social handles and numeric facts are protected and restored. Incomplete, refused, malformed, fact-changing or wrong-language responses never become a current translation. These literal checks do not establish perfect semantic accuracy; the editor reviews the generated prose in the existing editorial workflow. Safe categorical diagnostics contain no article text, response body, credentials or protected markers.

Readers use the existing language switch: Arabic is the default article URL, and English uses `?lang=en`. An English source therefore appears as Arabic at the default address once its Arabic version exists, with the original English available through the language switch. Translated pages identify automatic translation and link to the source. Their titles, descriptions, author, direction, schema and sharing metadata use the selected version. Valid bilingual versions have separate canonicals and reciprocal `hreflang`; RSS can use `?lang=en`, and the live sitemap advertises both current versions. A missing translation shows the original with a notice. Public reads, feeds and sitemap requests never invoke AI.

For an existing saved article, **Generate translation** prepares the missing version through the authenticated, CSRF- and revision-bound `translate` action. On a scheduled or published record this does not repeat delivery, change the source, withdraw the article, or change its removal date. Both versions share the original publication and expiry lifecycle, so withdrawal and HTTP 410 apply to both. The migration initializes legacy articles without invented translations; existing approved queued jobs can still deliver their original text without an AI call.

## Configuration and Meta authorization

These are server-side Worker settings in `deployment/cms/wrangler.jsonc`, not browser `VITE_` variables:

| Setting                         | Current value or requirement                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------ |
| `CMS_PUBLISHING_ENABLED`        | `"true"`; website scheduling and delivery are enabled. Set to `"false"` to stop future claims. |
| `CMS_EXPIRY_ENABLED`            | `"true"` in the removal extension; enables future removal claims independently of the publishing switch. |
| `CMS_SEARCH_DISCOVERY_ENABLED` | `"true"`; announce changed public news feeds to Google's WebSub hub on the existing fifteen-minute reporting trigger. |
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

Migration `0013_publishing.sql` adds `cms_publishing_posts`, `cms_publishing_deliveries`, and `cms_publishing_audit` to the existing CMS database. The additive `0014_publication_expiry.sql` adds nullable `cms_publishing_posts.remove_at` and `cms_publishing_removals`. Migration `0015_publication_archive.sql` adds nullable `cms_publishing_posts.deleted_at` and `cms_publishing_delivery_history`; existing records remain active and no stopped job is moved without an explicit eligible return-to-draft action. Migration `0016_publication_translations.sql` adds detected language, translated fields, status and source fingerprint to the existing post table. Migration `0017_publication_discovery.sql` adds independent receipt/retry rows for the two public feed announcements. These migrations do not purge content or alter the analytics or Messenger stores. D1 batches commit their statements together; do not replace them with unsupported explicit transaction statements. [D1 database API](https://developers.cloudflare.com/d1/worker-api/d1-database/)

For an initial production launch, keep publishing disabled and both Meta publishing/deletion approvals false, apply the remote migrations, and deploy the CMS before the public website's new navigation and robots entry. For upgrades, apply the new additive migration before deploying a Worker that reads its columns and tables: `0014_publication_expiry.sql` for removal, `0015_publication_archive.sql` for cancelled-post reuse and Deleted, `0016_publication_translations.sql` for bilingual articles, and `0017_publication_discovery.sql` for automatic feed announcements. Preserve existing article records and reviewed authorization settings:

```sh
npm run cms:d1:migrate:remote
npm run cms:deploy
```

`cms:deploy` builds the CMS and runs a read-only production preflight before deployment. The discovery extension requires all 17 migrations, including `0017`, against remote history and all required columns in the six publishing tables, including translation and discovery state. The fixed account, Worker and database identity are also checked. Pending migrations, unexpected remote migrations, and incomplete schema block deployment. The release command never applies migrations or resets storage automatically.

Verify Access protection, draft privacy, `/news/` HTML, unknown-article 404s, RSS, and sitemap responses on the actual hostnames. Then release the public website through its existing deployment process. Keep publishing disabled throughout initial deployment checks. For the removal extension, also verify the schema/status response, that old posts have no deadline, and a deliberately approved website-only deadline through publication, expiry and HTTP 410 without changing unrelated posts. The minute cron runs publishing and independent removal; the existing 15-minute comments/history work retains its separate cadence. New Cron Trigger changes can take time to propagate. [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

For the cancelled-post extension, verify return-to-draft on a deliberately cancelled, never-published test version: its ID stays the same, stopped jobs remain in history, approval and schedule are cleared, and no new delivery is queued. Check recoverable deletion, the Deleted list and restore to cancelled without publishing. Confirm that published, uncertain and in-flight versions reject these actions. Record production verification separately after migration `0015` and deployment; passing local fixtures alone is not a live release record.

For the Unpublish extension, verify a deliberately approved website-only test publication through explicit Unpublish, immediate public withdrawal, confirmed removal, and same-ID return to draft. Inspect the archived delivery and removal receipts and confirm that no new job exists before a new approval and schedule. Verify that unsafe partial removals, concurrent publishing/removal claims and stale revisions cannot return or delete a still-live version. Preserve unrelated publications and record this release's actual production checks separately; the existing 15-migration preflight remains required.

For the optional-link extension, verify plain text, raw URLs, named Arabic/English links, malformed syntax and unsupported destinations in both preview and article HTML. Confirm escaped HTML, safe link attributes and matching caption limits at each exact boundary. Existing publication, removal and history behavior must retain its regression coverage. Record deployment and live verification separately; local parser and provider fixtures alone are not production evidence.

For the news presentation and discovery release, verify that both prerendered homepages contain the image and correct archive link without JavaScript, that the main and article sitemaps expose their intended canonical URLs, and that public image responses permit indexing while private API responses remain protected. Inspect the homepage, archive and article at phone and desktop widths, including square article images and the no-image state. Confirm that expiry and Unpublish still remove articles from public lists and feeds. Record the actual deployed responses separately; local layout checks and sitemap entries are not proof of Google indexing.

## Production repair — December 11, 2026

The first production Worker update was running before migration `0013_publishing.sql` had been applied remotely. Missing tables caused both saved-post requests and the public news archive to return HTTP 503. The reviewed additive migration was applied to the existing CMS database; all 13 migrations and the required publishing columns were verified before deploying the repair. Existing content and media were preserved.

Live checks confirmed that the authenticated CMS can load and save the article draft, and that a subsequent owner-approved website publication reaches its permanent article URL. The archive, RSS and sitemap recover successfully, while unknown article URLs retain HTTP 404 and `noindex`. The public shell now matches the main site's logo, blue/orange branding, Cairo typography, Arabic navigation and footer. English changes interface labels; it does not translate article content. Standalone phone numbers and URLs retain left-to-right order within Arabic articles.

Publishing status now probes the actual schema and disables delivery when storage is not ready. Missing setup and temporary storage failures have distinct safe messages. The editor retains channel readiness and the current draft when saved-content reads fail. These checks complement the release preflight; no request creates tables or applies a migration automatically.

For a website-only launch, an operator can deliberately enable `CMS_PUBLISHING_ENABLED` while leaving both Meta approval flags false. Review the schedule list before enabling: due jobs may run once the switch is active. Publish only deliberately approved website content, verify its permanent URL, and establish real social authorization before enabling a Meta channel. A controlled live social delivery check is a separate publishing action, not part of fixture testing.

To stop new scheduling and future scheduler claims, set `CMS_PUBLISHING_ENABLED` back to `"false"` and deploy the Worker configuration. This does not cancel an invocation already in progress, retract published content, or remove existing queued jobs. Review those jobs before re-enabling. There is no exact-once delivery guarantee across D1 and an external social API; uncertain outcomes are retained for investigation.

Removal has a separate switch: `CMS_EXPIRY_ENABLED = "true"` continues processing due removals even while publishing is disabled. Setting it to `"false"` stops future removal claims after deployment, but does not cancel an in-flight DELETE, restore an expired website article, or erase stored deadlines. Review due removal jobs before re-enabling it.

The expiry release passed 427 backend integration tests, 369 CMS UI tests, type checks, lint and the Worker build. Clock-driven HTTP tests verified article HTTP 410 and removal from the archive, RSS and sitemap at the exact deadline before cleanup runs, while preserving editorial history and shared media. Production checks verified the new controls, schema readiness and healthy public news/feed responses. No existing publication was given a deadline or deleted as a deployment test.

Publishing and removal each process up to three jobs per minute invocation. Stale-lease recovery is batched so the combined worst-case fixture stays within 50 D1 queries. The separate 15-minute reporting invocation does not repeat publishing or removal work. Website visibility checks enforce the deadline directly; external deletion can wait for a scheduler claim or provider response.

## Cancelled-post recovery release — December 11, 2026

Migration `0015_publication_archive.sql` and the updated CMS Worker are deployed. Release checks verified the pinned production database, all 15 migrations, and the five publishing tables. The release passed 438 backend integration tests, 376 CMS UI tests, type checks, lint and the Worker build/dry run. SQLite-backed HTTP tests exercise cancelled → draft → edit → review → approval → fresh delivery, plus recoverable deletion and restore without publication. Regression coverage protects published or uncertain deliveries, atomic history preservation, concurrent actions, and public visibility.

The authenticated production CMS shows **Return to draft** and **Delete cancelled post** for the existing cancelled YouTube promotion. The published lost-phone notice shows **Removal · Scheduled** with its latest saved deadline of December 12, 2026 at **2:01 AM America/Denver** (`2026-12-12T09:01:00.000Z`). At the check, this was still a future deadline: the removal row had zero attempts and no error. The earlier `pending` label did not mean an overdue or failed removal. The deployment did not change that deadline or either post's content or editorial state.

Production news, RSS and sitemap responses remain HTTP 200, the published article remains available before expiry, unknown articles return HTTP 404, and unauthenticated Deleted-library requests remain protected by Cloudflare Access. Live verification was read-only; no test post was published or deleted and no social delivery or deletion was attempted. The new background refresh reports current results without overwriting an unsaved editor.

## Unpublish release — December 11, 2026

The CMS Worker and administration assets containing **Unpublish**, its explicit confirmation, and confirmed-removal Return/Delete controls are deployed. No migration beyond the existing 15 was needed. The release passed 447 CMS backend integration tests, 383 CMS UI tests, global type checks, lint and the Worker build/dry run. A separate implementation review checked receipt preservation, removal replay protection, atomic return/delete eligibility and the race where an additional channel finishes publishing during the removal-capability check. A bound published-job count forces a reload and capability recheck in that case.

SQLite-backed HTTP tests verify immediate website HTTP 410 and exclusion from the archive/RSS/sitemap, blocking editing and deletion before confirmed removal, independent cleanup while publishing is paused, fresh reviewed publication after return to draft, and delete/restore without republication. History tests retain the complete delivery and nested removal receipt, including original IDs and attempt details, and verify rollback if archiving fails. No live article was unpublished, returned, deleted or republished as a test.

Production checks confirmed healthy HTTP 200 news, RSS, sitemap and the existing article before its chosen deadline; unauthenticated Unpublish requests remain protected by Cloudflare Access. The served CMS asset contains the new confirmation and action code. The authenticated CMS loaded successfully after refresh, but native Chrome automation timed out when selecting a post, so the final live control/confirmation walkthrough was not completed. No confirmation was submitted. Local component and complete HTTP lifecycle tests passed; no live social deletion is claimed.

## Article links release — December 11, 2026

The CMS link editor, website preview, public article renderer and body-based social caption conversion are deployed. No migration or content rewrite was needed; the release preflight verified the existing 15 migrations and publishing schema. Validation passed 462 backend integration tests, 391 CMS UI tests, global type checks, lint and the Worker build/dry run. The tests cover selection/cursor insertion, pending input preservation, exact whitespace, body and caption limits, normalized URLs, Arabic labels, escaped HTML, unsupported targets, punctuation and maximum-size text. An independent parser review found and verified the correction of a quadratic punctuation-trimming path; parsing now handles article-sized bracket runs without repeated suffix scanning.

Live checks of `https://rayanfm.net/news/rayan-fm-official-instagram/` returned HTTP 200 and confirmed actual article-body anchors for `https://www.instagram.com/rayanfm.90.2/` and `https://rayanfm.net/`, both with `_blank` and `noopener noreferrer`. The news archive, RSS and sitemap remain HTTP 200, and the served CMS bundle contains **Add link** and **Insert link**. No test publication, content update or social request was made during deployment verification.

## News presentation and discovery release — December 11, 2026

Commit `ef93702` deployed the larger featured news story, two-column secondary cards, uncropped poster images, large social/search preview metadata, image sitemap entries and bilingual homepage news feature. The existing CMS release verified all 15 migrations before deploying; no new migration or editorial data mutation was needed. The [GitHub Pages release](https://github.com/moneersh/RayanRadio/actions/runs/48757984547) completed successfully for the homepage and main sitemap changes. Local validation passed 471 CMS backend tests, 394 website unit tests, 51 generated-page/SEO tests, type checks, lint and both production builds.

Live checks confirmed the new archive HTML and imagery, the homepage feature in Arabic and English, the canonical `/news/` entry in the main sitemap and news links in `llms.txt`. Public media GET/HEAD now omit the inherited `noindex` header while private CMS/API and missing-media responses retain their existing protection. Real article images remained unchanged 1,254 × 1,254 JPEGs. Native Chrome inspection confirmed the full featured poster and the large homepage studio feature; no public article was republished as a test.

Using the existing verified `sc-domain:rayanfm.net` Search Console property, the news sitemap was submitted successfully. Its first list response temporarily showed “Couldn't fetch”; the subsequent detail report read **Sitemap index processed successfully**, with discovered-page counts still processing at the check. Google's actual live URL test for `https://rayanfm.net/news/` reported **URL is available to Google** and **Page can be indexed**. The explicit indexing request then returned **Indexing requested**, confirming addition to Google's priority crawl queue. No domain ownership, account access or security permissions were changed. Indexing, ranking and thumbnail selection remain Google's decisions.

## Automatic article translation release — December 11, 2026

Migration `0016_publication_translations.sql` and the bilingual CMS/news renderer are deployed. The release preflight verified the existing production identity, all 16 migrations and the complete publishing schema. Validation passed 501 CMS backend integration tests, 399 CMS UI tests, global type checks, lint and the production build. Independent public-rendering review passed 37 relevant tests covering language selection, canonical and alternate URLs, RSS, sitemap, private/expired exclusions and the absence of AI calls on public reads.

The live Workers AI model completed strict Arabic-to-English validation for a full published article in 48.5 seconds. A separate English-to-Arabic public-text probe passed in 13.5 seconds. The final limits allow variable service latency: 120 seconds per call, 180 seconds for the complete translation and 210 seconds for the client save/translation request. Incomplete or rejected responses still preserve the source and require an explicit retry; they do not become public translation variants.

During release verification the administrator independently published `basalt-mountain-traditions-and-cultural-heritage` through the updated CMS. Its complete English version is current and its Arabic and English article URLs both returned HTTP 200 with the expected language, headline and self-canonical. The English page identifies automatic translation and links to the original. The named source-book destination remained identical in both versions. This article was not edited or published by deployment verification.

The five earlier articles—Instagram, WhatsApp, Facebook, the lost-phone notice and YouTube—were translated through the same revision-bound publishing command using a temporary, localhost-only maintenance runner with a fixed ID allowlist and the audit actor `codex:article-translation-backfill`. A concurrent administrator retry caused one Instagram revision conflict; the guard preserved that newer revision, and a subsequent fresh-revision attempt succeeded. The completed translations passed strict validation, with model-request durations between 41.8 and 61.7 seconds. The runner was stopped and its local endpoint confirmed unreachable. No social publishing or deletion request was made.

Final public checks verified ten original-article language responses, both localized archives, both RSS feeds and the bilingual sitemap. Exact baseline comparisons confirmed all five original titles, summaries, bodies, authors, images, slugs, public addresses and publication times unchanged. A separate final remote database check confirmed identical delivery IDs, external receipts, attempt counts and removal deadlines for those five articles. Together with the administrator's new article, six published articles had current English versions at the final check. These discovery signals do not establish Google's actual indexing or ranking.

## Automatic search discovery release — December 11, 2026

Migration `0017_publication_discovery.sql` and Worker version `b7a4c32b-e5c6-4ad8-b76b-bcb63390a5c3` are deployed. The release preflight verified all 17 migrations and the six publishing/discovery tables. All 525 CMS backend tests passed, along with global type checks, lint, the production build and deployment dry run. The maximum-load scheduled integration measured 35 D1 binding calls while importing Facebook comments, recording radio history and notifying both feeds; the recovery bound is 37, below the free-plan limit of 50. D1 batches count as one binding call. Publishing/removal retain their existing minute invocation.

Cloudflare rejected an additional cron because the account already had its five free-plan triggers. The final release reuses the existing fifteen-minute reporting trigger and enables `CMS_SEARCH_DISCOVERY_ENABLED`, with no plan purchase or additional trigger. Notification requests use manual redirect handling and reject redirects; this works with the pinned Worker compatibility date without broad compatibility changes. Public feeds are rendered through the existing filtered renderer internally because same-zone HTTP fetches would bypass the news Worker route.

The signed-in Search Console property `https://rayanfm.net/` showed `/news/sitemap.xml` as **Success**, last read December 11, with six discovered pages at inspection. That is the processed sitemap report, not a claim that every article or language version is indexed. Its main `/sitemap.xml` was also successful. Every future confirmed website delivery automatically enters the dynamic news sitemap without a per-article submission.

A temporary localhost-only runner used the actual scheduled notifier and remote discovery receipt table while stubbing unrelated Facebook/radio jobs. Google accepted announcements for both canonical public RSS topics. The receipt hashes matched the exact live feed bytes, and a second unchanged run left the receipts unchanged. The runner was stopped and confirmed unreachable. Final public checks confirmed both feed declarations and headers, the bilingual sitemap and robots entry, and all six existing article records unchanged. No test article, social post, unpublish or removal was performed. Hub receipts establish accepted feed notifications, not Google's subsequent crawl or index outcome.

## Later phases

This release uses D1-backed jobs and Cron, not Cloudflare Queues. Dedicated R2 media storage, team roles, video processing/distribution, expanded OAuth lifecycle handling, a unified publishing-performance model, and AI-assisted production remain future phases. Existing analytics modules are available separately; they are not newly unified by this module. Any AI-generated publication should still pass the editorial approval workflow.

Official developer references above were reviewed on December 11, 2026. Recheck provider requirements before changing API versions or adding media types and platforms.
