# Search discovery

The production origin is `https://rayanfm.net`. Arabic is published at `/`; English uses `/en/`. Both languages have independent canonical URLs. The language switch preserves the current page. Legacy query-language links on Vue pages redirect to the appropriate language path. News uses its own canonical language routes: `/news/` and `/news/?lang=en`; do not strip that English query or redirect it to the Arabic archive.

`src/seo/site.ts` is the shared source for canonical URLs, metadata and JSON-LD. Station contact details and social links must match the public contact information. Program names, descriptions, images, schedules and linked playlists come from the published CMS records in D1; only active, undeleted programs appear in the live sitemap.

Program detail canonicals use the existing descriptive slug, for example `/programs/sabahak-ma-rama/` and `/en/programs/sabahak-ma-rama/`. Internal-ID links issue permanent redirects to the current descriptive slug through the CMS Worker. The static build also retains full-content aliases as an origin fallback. Only canonical slug URLs appear in sitemaps, public directory links, structured data and `llms.txt`.

The previously published Arabic Contact URL `/اتصل-بنا/` also ships the complete Arabic Contact page with `/contact/` as its canonical. The existing `/Home` and `/PrivacyPolicy` compatibility routes ship their corresponding content too. `legacyPageAliases` records these known old addresses for the renderer, metadata and browser normalization. They are excluded from the sitemap. Unknown URLs retain an HTTP 404 response with a bilingual error page and navigation links; the fallback does not automatically redirect them to the home page.

`src/seo/head.ts` supplies the same search, Open Graph, Twitter, canonical, language-alternate, and safely serialized JSON-LD output to the browser and static renderer. Search descriptions use the concise `seoDescription` / `seoDescriptionEn` program fields; full editorial descriptions remain visible on the page and in its `RadioSeries` data. Main pages have dedicated sharing titles and descriptions in their `ogTitle` / `ogDescription` translations.

`SOCIAL_CHANNELS` in `src/seo/site.ts` records the station's existing Facebook, YouTube, Instagram, Google Profile, X, TikTok, and WhatsApp profiles. Active listening platforms and the direct audio URL come from the same `BroadcastingPlatforms.json` records used by Contact. The station's `sameAs`, `ContactPoint`, editorial-policy link, `BroadcastService` access channels and `AudioObject` describe those public destinations. Programs identifies its visible station-program directory as an `ItemList`; no consent-gated YouTube videos or channel statistics are invented in structured data. About identifies its actual mechanisms, institutional goals and editorial standards as page sections.

The homepage links to the localized Programs directory through visible HTML anchors in the hero and page navigation, rather than duplicating the full directory. Programs includes a visible station-program directory with descriptive links to every active program in the current language. These links and their topic hashtags are present in the initial HTML, independently of the YouTube privacy choice. Program detail tags have Arabic and English versions. Station hashtags such as `#إذاعة_الريان`, `#جبل_البازلت`, `#RayanFM`, and `#BasaltMountain` identify relevant topics for visitors and social sharing; they do not replace useful page content or guarantee search rankings. No hidden hashtag lists or meta-keywords tag is added: [Google does not use meta keywords for indexing or ranking](https://developers.google.com/search/docs/crawling-indexing/special-tags).

Every production build uses `scripts/build/prerender.ts` to render the actual Vue page components to HTML for all public routes in both languages. Visitors and crawlers receive the same content. Route CSS is included before JavaScript loads. The client replaces this initial HTML once routing is ready, then updates metadata on navigation. Core pages retain static origin HTML. The CMS Worker overlays published About and Programs content for all visitors, preserving the current JavaScript, styles, navigation and player. New program slugs return complete HTTP 200 HTML immediately; hidden or archived programs return HTTP 404 with noindex. Storage or template failures return HTTP 503 with noindex and Retry-After instead of publishing an empty directory. The old bot-specific Express rendering server is not required.

Every static build refreshes the public staff, published chairman and program feeds before rendering, using `PRERENDER_CMS_ORIGIN` (`https://rayan-fm-public-content.rayanfm902.workers.dev` in CI). It validates complete public responses, sends no credentials, and identifies Node build reads as `RayanFM-Prerender/1.0`. Each feed gets at most two eight-second attempts: network failures, timeouts, HTTP 429 and server errors may retry once; rejected requests, redirects, malformed JSON and invalid documents do not retry. Warnings report only a bounded HTTP status or failure category, never provider bodies or private details. Unavailable chairman content is omitted without a repository fallback. `requirePublishedStaff`, `requirePublishedPrograms` and `requirePublishedCareers` block a static deployment when their published feeds are unavailable, while accepting valid empty directories after records have been removed. The read-only build gateway forwards only the four exact public GET feed paths for programs, staff, the chairman statement and Careers through a CMS service binding. It has no D1 binding, admin UI or write routes, forwards no visitor credentials, rejects queries and redirects, and bounds response time and size. This avoids the Free Bot Fight Mode challenges that GitHub build IPs receive on the station zone, without changing that protection. No fetch time is advertised as a content update; saved public CMS dates remain the freshness evidence.

The build regenerates `public/sitemap.xml`, `public/llms.txt` and their deployment copies, plus `dist/programs-sitemap.xml`, for all canonical pages. Production `/sitemap.xml` and `/programs-sitemap.xml` are rendered directly from current published CMS content, so new and removed programs are reflected without a frontend build. The latter includes both languages, artwork, reciprocal alternates and each program’s saved `updatedAt`; the main sitemap also considers published staff/chairman dates for About and program dates for Programs. `/programs-snapshot.json` supplies the current validated public document to deployment verification and remains noindex. Sitemap `lastmod` comes from the last committed change to that route's relevant content/metadata sources; About also considers the validated snapshot's staff/content update time. Shared metadata, navigation, translations and public channel records are treated as shared page sources. A full Git checkout is required; dates are omitted for shallow/no-history checkouts or uncommitted relevant sources. Rebuilding unchanged content never assigns today's date. `llms.txt` now includes the official social channels and listening destinations, but remains a convenient content index rather than a Google requirement or a guarantee of AI citations.

Each active employee has a canonical `/team/{english_name}/` page and an English `/en/team/{english_name}/` counterpart, using lowercase words joined with underscores. The name, role, optional portrait, safe Markdown biography, public details and supplied social links come from the CMS. English name edits produce a new canonical name URL while old ID and saved name aliases permanently redirect to it. Current unique slugs and alias history are persisted in the staff record; migration `0021_staff_profile_slugs.sql` enforces uniqueness without changing names, translations or publication dates. `shared/staff-profile.mjs` provides consistent titles, plain search summaries, canonicals, reciprocal language alternates and `ProfilePage`/`Person` structured data to the Vue app and live Worker. An episode or playlist link is not asserted as the person's identity, and an absent portrait is not replaced by the station logo in the Person markup. [Google explicitly supports employee profile pages](https://developers.google.com/search/docs/appearance/structured-data/profile-page).

The live main sitemap and dedicated `/team/sitemap.xml` include both employee languages and actual per-profile saved dates. Only current name URLs appear in those sitemaps; ID and previous-name aliases are excluded. The dedicated `/team/` directory and `/en/team/` link to every active profile, using `CollectionPage` and `ItemList` markup. About links to the directory and retains its old `#team` anchor. The live directory, both sitemap directory entries and all individual profiles update from the CMS without a rebuild. The existing public content RSS/WebSub feeds also announce staff edits and removals alongside Programs and Careers. Saved changes are reflected without a frontend rebuild; deleted or inactive profiles return 404/noindex, and failed public reads return retryable 503/noindex. The current public staff snapshot is also noindex. These changes make profiles discoverable and eligible for indexing; they do not guarantee Google indexing, a rich result, or a ranking.

Run:

```sh
npm run type-check
npm run build
npm run test:seo
npm run test:seo:unit
npm run seo:deployment:check
```

`tests/seo/prerender.test.ts` checks the generated HTML without JavaScript, canonical URLs, reciprocal language links, JSON-LD, route styles, and sitemap coverage. The unit tests cover metadata changes during navigation and language switching. The deployment workflow runs these checks. Do not overwrite `dist/404.html` with the home page; its error response and the client error page must remain non-indexable.

`seo:deployment:check` is a read-only check of the published site: it inspects every canonical page in both languages, all retained ID and page aliases, the current program sitemap, permanent redirects for `/about` and `/programs`, the sitemap, robots.txt, genuinely missing paths, the non-indexable fallback, and the Google tag installation. Missing paths must return HTTP 404 with noindex and no automatic redirect. It does not send tracking events. CMS/catalog readiness is verified separately. A passing local build does not prove that the edited source has been deployed or that Google has indexed it. Private Analytics reports and Search Console ownership also require their separate authenticated access.

The generated-page checks also verify unique summaries, public program links, social previews, station contact/frequency data, and the fallback's `noindex`. The fallback is crawlable in robots.txt so search engines can read that instruction; it remains excluded from the sitemap.

After deployment, verify ownership in Google Search Console and Bing Webmaster Tools, then submit `https://rayanfm.net/sitemap.xml` and `https://rayanfm.net/programs-sitemap.xml`. Future published programs enter these already registered sitemaps automatically; individual submissions are unnecessary. Inspect `/`, `/en/`, and a program page in Search Console's URL inspection tool. Check that the live HTML and canonical URLs match the deployed files. Check CDN/firewall logs if a crawler receives 403 or 429 responses: robots.txt alone cannot override hosting blocks. No deployment or external sitemap submission is performed by the build.

News articles are served by the CMS Worker and automatically enter the separate, registered `https://rayanfm.net/news/sitemap.xml` once website delivery is confirmed. Their current Arabic and English versions do not require a frontend rebuild or individual sitemap submission. The existing fifteen-minute reporting job announces changed public RSS feeds through Google's WebSub hub; receipt and retry state is stored separately from editorial delivery. This is automatic discovery, while actual crawling and indexing remain Google's decisions. See the [Publishing Center discovery workflow](PUBLISHING_CENTER.md#automatic-announcements-to-google) and [Google's sitemap/WebSub guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap).

## Automatic CMS discovery for Programs, News and Careers

Published content in all three areas is available as current, crawlable Arabic and English HTML. Programs and Careers update their live sitemaps immediately, including additions, saved edits and removals from publication. The main sitemap includes both News archives with reciprocal language alternates. Careers archive dates retain real closure/archive changes and elapsed deadlines after the newest opportunity leaves the directory; private applications, notes, contacts and settings never supply a public freshness date.

`/content-updates.xml` and `/content-updates.xml?lang=en` are public RSS feeds for current Programs and Careers. They contain directory links and the latest public records, saved modification dates, and canonical detail links. Both appear as Sitemap declarations in `robots.txt`, using Google's supported RSS sitemap format, and public Programs/Careers pages link to their matching feed. The existing fifteen-minute reporting trigger announces changes to these two feeds and the two existing News feeds through Google's WebSub hub. `CMS_SEARCH_DISCOVERY_ENABLED` controls both independent notifiers. Content receipts live in `cms_content_discovery` (migration `0020_content_discovery.sql`); News receipts stay in `cms_publishing_discovery`. One public Programs/Careers snapshot serves both feed languages, and the combined reporting workload is tested against the existing database-query budget.

An actual change to an already-published News translation records a public-content change audit marker. Public `updatedAt`, sitemap dates and article `dateModified` use that saved marker alongside the publication date. RSS includes `atom:updated`, so a body-only translation correction changes the feed even if its title and summary stay the same. Identical translation output and internal approval/delivery activity do not fabricate a new public update date or republish a delivery.

Sitemaps and successful hub receipts support discovery; they do not establish that Google indexed a URL. Search Console's indexing report and URL Inspection remain the source for Google's current status. The ordinary Google Indexing API is not used for generic radio programs, news, volunteering or training pages: it is limited to pages that meet Google's eligible job-posting or live-video requirements. Drafts, closed/expired opportunities, private application forms and applicant records retain their indexing exclusions.

On December 11, 2026, Search Console accepted the refreshed main sitemap and processed the program sitemap successfully, discovering all 12 Arabic/English canonical program URLs then published. The new `maather-jabal-al-bazalt` program was discovered through that sitemap; its individual indexing request was accepted into Google’s priority crawl queue. This is a submission and discovery receipt, not confirmation that all current page revisions are already indexed.

On December 12, 2026, the station's signed-in Search Console accepted `careers-sitemap.xml` and reported **Success** with four discovered URLs: the two public Careers archives and the current opportunity in both languages. Programs and News also reported **Success**, with 12 and 14 discovered URLs respectively. These are sitemap-processing results, not counts of indexed search results.

References:

- https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics
- https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
- https://developers.google.com/search/docs/appearance/ai-features
- https://developers.openai.com/api/docs/bots

## Reel checklist audit - November 29, 2026

Reviewed the 20-item on-screen checklist in [Ahmed Abd El Nasser Tech's SEO reel](https://www.facebook.com/reel/1662579845420226) against source, generated HTML and the public site. The public crawl sampled all 28 localized sitemap pages and 36 same-origin assets. All returned HTTP 200; HTTP and www variants redirected to canonical HTTPS, and the missing-page response remained HTTP 404 with noindex.

| # | Video checklist item | Evidence / result |
| --- | --- | --- |
| 1 | sitemap.xml | Build-generated sitemap covers every canonical active program and core page in Arabic and English. |
| 2 | robots.txt | Public Google/Bing crawling allowed; sitemap advertised; API/admin areas excluded. Cloudflare adds its own managed bot policies. |
| 3 | noindex | Indexable public pages allow indexing; unknown/error pages remain noindex and outside the sitemap. |
| 4 | canonical | Shared metadata supplies one canonical and reciprocal language alternates; numeric program aliases canonicalize to descriptive slugs. |
| 5 | title | Unique localized title verified on every public sitemap page. |
| 6 | description | Unique localized description verified on every public sitemap page. |
| 7 | one H1 | Generated-page checks require exactly one main H1. |
| 8 | H1/H2/H3 hierarchy | Program Info is a styled paragraph before the program H1; generated pages check heading order and ascending skips. |
| 9 | image alt | Every generated image has alt; decorative platform icons use empty alt and informative artwork retains a label. |
| 10 | structured data | RadioStation, WebSite, broadcast/audio, program series, lists and breadcrumbs parse successfully and reflect visible content. No rich-result eligibility is assumed. |
| 11 | internal linking | Server-rendered program directories expose all active programs; detail-page return links target the station directory. |
| 12 | broken links | Public crawl found no broken internal page/fragment links; all 36 sampled images, CSS and JavaScript assets returned 200. |
| 13 | descriptive slugs | Canonical program URLs now use existing word-based slugs; old numeric links remain supported. |
| 14 | image optimization | Artwork uses reserved aspect ratios; fixed-size icons have dimensions; off-screen images use lazy loading and asynchronous decoding where appropriate. |
| 15 | Core Web Vitals | Local mobile Lighthouse: Performance 97, LCP 1.9s, CLS 0, TBT 180ms. These are one lab run, not real-user field results. |
| 16 | mobile | Chrome device emulation checked at 390 by 844; navigation, hero and fixed player fit the viewport. |
| 17 | HTTPS | HTTP and www variants redirect to canonical HTTPS; production returns HSTS. |
| 18 | og:image | Default sharing PNG is 1200 by 630 and loads successfully; program sharing images are route-specific. |
| 19 | browser console | Browser audit identified radio-status API 503 responses. Shared refreshes now retain their HTTP owner context; post-deployment serial, concurrent, expiry and canceled-request checks returned valid HTTP 200 responses. |
| 20 | llms.txt | Generated, publicly accessible station/content index, updated with canonical program slugs. Optional for AI consumers. |

The same local mobile Lighthouse run scored Accessibility 100, SEO 100 and Best Practices 81. Browser data was preserved during auditing. A deprecated StorageType.persistent warning came from Cloudflare's injected challenge-platform script, and the report also noted missing production source maps. Protections were not disabled and public source maps were not enabled to chase a score. Performance scores can vary by device, cache and network. Google's public PageSpeed endpoint returned a quota error, so real-user field metrics were not measured.

Cloudflare's managed robots section currently restricts several assistant-fetch user agents independently of the origin file. That is a separate policy from public Googlebot/Bingbot access and from AI training agents. No crawler-security policy was changed in this audit. Google explicitly says [AI search does not require additional AI text files](https://developers.google.com/search/docs/appearance/ai-features); an llms.txt file does not guarantee indexing, ranking or AI citations.

### Deployment verification

The [frontend deployment](https://github.com/moneersh/RayanRadio/actions/runs/46269731418) completed successfully. Live checks passed all 28 canonical localized pages and all 16 retained numeric aliases. The old numbered pages return full content with the corresponding slug canonical; client navigation replaces the old URL while retaining language, query values and fragments.

The console investigation located an unexpected Worker error at the shared radio-refresh await. Each newly created refresh now retains its request context through Cloudflare's documented waitUntil lifetime, while genuine provider failures still return 502 and cached results retain their freshness limits. The CMS fix passed 210 integration tests and was deployed as version 3d13d6f4-a8ee-4558-a6c6-b3c6478fe4c3, preserving existing variables and secrets.

After deployment, two serial and three concurrent public status requests returned HTTP 200 with valid, fresh aggregate data. After a real 33-second cache expiry and a canceled caller, both subsequent normal requests returned HTTP 200 with an advanced observation timestamp. The precise production cancellation failure was not reproduced locally; the production recovery and post-deployment sequence were verified directly. Public staff and chairman feeds also remained available.

## Search Console exclusion audit — December 7, 2026

The signed-in Page indexing report (last updated December 3) showed 32 indexed URLs and 31 excluded URLs. Its submitted sitemap was successful, last read December 5, with 28 discovered canonical pages. These counts describe different URL sets; excluded historical duplicates do not imply that the corresponding current pages are absent from Google.

| Exclusion | Actual examples | Finding and handling |
| --- | --- | --- |
| Page with redirect (24) | `?lang=ar`, `?lang=en`, numbered program URLs | Existing normalization moves visitors to localized canonical pages. Keep these duplicate URLs outside the sitemap. |
| Not found (3) | `/اتصل-بنا/`, `/about`, `/programs` | Restore the known Arabic Contact alias. The other two already return permanent redirects to their trailing-slash destinations. |
| Alternate with proper canonical (1) | `/programs/2/` | Correctly identifies `/programs/sameena-sotak/` as canonical. |
| Discovered, currently not indexed (2) | `/programs/4/`, `/programs/10/` | Full-content aliases for `/programs/nabahm/` and `/programs/7keli-3an-baladi/`. URL Inspection confirmed both canonical destinations are already on Google. |
| Crawled, currently not indexed (1) | `/kcy2/` | No matching content exists in the source or history. Preserve its genuine HTTP 404 and noindex; remove the generic automatic homepage redirect. |

URL Inspection also confirmed `/contact/` is already indexed. All five exclusion validations were already started on December 6. Do not turn historical aliases into independent canonical pages, fabricate a page for `/kcy2/`, or treat pending validation as a failed deployment. Google must recrawl before historical report categories change; redirected, duplicate and missing URLs can correctly remain excluded. See [Google's Page indexing report guidance](https://support.google.com/webmasters/answer/7440203) and [recrawl guidance](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl).

On December 13, 2026, the verified `sc-domain:rayanfm.net` Search Console property accepted and processed `/team/sitemap.xml` with zero errors and warnings. At submission it contained 22 profile URLs and 22 images; URL Inspection reported 15 profiles as discovered but not indexed and seven as unknown to Google. The dedicated Team directory URLs join that same registered sitemap automatically. These are submission and inspection results, not confirmation that the profiles are indexed.
