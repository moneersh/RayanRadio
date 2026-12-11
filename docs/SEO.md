# Search discovery

The production origin is `https://rayanfm.net`. Arabic is published at `/`; English uses `/en/`. Both languages have independent, trailing-slash canonical URLs. The language switch preserves the current page. Legacy `?lang=ar` and `?lang=en` links redirect in the client to the appropriate language URL.

`src/seo/site.ts` is the shared source for canonical URLs, metadata and JSON-LD. Station contact details and social links must match the public contact information. Program names, descriptions and images come from `src/data/programs.json`; only active programs appear in the sitemap.

Program detail canonicals use the existing descriptive slug, for example `/programs/sabahak-ma-rama/` and `/en/programs/sabahak-ma-rama/`. Numeric links remain available as 16 full-content static aliases with the slug canonical; the client replaces those URLs while preserving language, query and fragment. Only canonical slug URLs appear in the sitemap, public directory links, structured data and `llms.txt`. These aliases are not HTTP 301 redirects on GitHub Pages.

The previously published Arabic Contact URL `/اتصل-بنا/` also ships the complete Arabic Contact page with `/contact/` as its canonical. The existing `/Home` and `/PrivacyPolicy` compatibility routes ship their corresponding content too. `legacyPageAliases` records these known old addresses for the renderer, metadata and browser normalization. They are excluded from the sitemap. Unknown URLs retain an HTTP 404 response with a bilingual error page and navigation links; the fallback does not automatically redirect them to the home page.

`src/seo/head.ts` supplies the same search, Open Graph, Twitter, canonical, language-alternate, and safely serialized JSON-LD output to the browser and static renderer. Search descriptions use the concise `seoDescription` / `seoDescriptionEn` program fields; full editorial descriptions remain visible on the page and in its `RadioSeries` data. Main pages have dedicated sharing titles and descriptions in their `ogTitle` / `ogDescription` translations.

`SOCIAL_CHANNELS` in `src/seo/site.ts` records the station's existing Facebook, YouTube, Instagram, Telegram, and WhatsApp profiles. Active listening platforms and the direct audio URL come from the same `BroadcastingPlatforms.json` records used by Contact. The station's `sameAs`, `ContactPoint`, editorial-policy link, `BroadcastService` access channels and `AudioObject` describe those public destinations. Home and Programs identify their visible station-program directory as an `ItemList`; no consent-gated YouTube videos or channel statistics are invented in structured data. About identifies its actual mechanisms, institutional goals and editorial standards as page sections.

Home and Programs include a visible station-program directory with descriptive links to every active program in the current language. These links and their topic hashtags are present in the initial HTML, independently of the YouTube privacy choice. Program detail tags have Arabic and English versions. Station hashtags such as `#إذاعة_الريان`, `#جبل_البازلت`, `#RayanFM`, and `#BasaltMountain` identify relevant topics for visitors and social sharing; they do not replace useful page content or guarantee search rankings. No hidden hashtag lists or meta-keywords tag is added: [Google does not use meta keywords for indexing or ranking](https://developers.google.com/search/docs/crawling-indexing/special-tags).

Every production build uses `scripts/build/prerender.ts` to render the actual Vue page components to HTML for all public routes in both languages. Visitors and crawlers receive the same content. Route CSS is included before JavaScript loads. The client replaces this initial HTML once routing is ready, then updates metadata on navigation. This works with static hosting; the old bot-specific Express rendering server is not required.

`build:static` refreshes the public staff and published chairman snapshots once before rendering, using `PRERENDER_CMS_ORIGIN` (default `https://admin.rayanfm.net` for GitHub Pages builds). It validates the public responses, sends no credentials, and renders published names, roles, biographies and the chairman statement directly into both About HTML files. Draft statements are excluded. Each request has an eight-second timeout; unavailable or invalid feeds produce an explicit build warning and retain the saved staff roster or omit the unavailable statement. No fetch/capture date is advertised as a content update. Normal local `build` stays offline unless `PRERENDER_CMS_ORIGIN` is explicitly supplied. CMS changes appear in initial search-engine HTML after the next frontend build/deployment; runtime visitors also retain the existing public-feed refresh.

The build regenerates `public/sitemap.xml`, `public/llms.txt` and their deployment copies for all canonical pages. Sitemap `lastmod` comes from the last committed change to that route's relevant content/metadata sources; About also considers the validated snapshot's staff/content update time. Shared metadata, navigation, translations and public channel records are treated as shared page sources. A full Git checkout is required; dates are omitted for shallow/no-history checkouts or uncommitted relevant sources. Rebuilding unchanged content never assigns today's date. `llms.txt` now includes the official social channels and listening destinations, but remains a convenient content index rather than a Google requirement or a guarantee of AI citations.

Run:

```sh
npm run type-check
npm run build
npm run test:seo
npm run test:seo:unit
npm run seo:deployment:check
```

`tests/seo/prerender.test.ts` checks the generated HTML without JavaScript, canonical URLs, reciprocal language links, JSON-LD, route styles, and sitemap coverage. The unit tests cover metadata changes during navigation and language switching. The deployment workflow runs these checks. Do not overwrite `dist/404.html` with the home page; its error response and the client error page must remain non-indexable.

`seo:deployment:check` is a read-only check of the published site: it inspects every canonical page in both languages, all retained numeric and page aliases, permanent redirects for `/about` and `/programs`, the sitemap, robots.txt, genuinely missing paths, the non-indexable fallback, and the Google tag installation. Missing paths must return HTTP 404 with noindex and no automatic redirect. It does not send tracking events. CMS/catalog readiness is verified separately. A passing local build does not prove that the edited source has been deployed or that Google has indexed it. Private Analytics reports and Search Console ownership also require their separate authenticated access.

The generated-page checks also verify unique summaries, public program links, social previews, station contact/frequency data, and the fallback's `noindex`. The fallback is crawlable in robots.txt so search engines can read that instruction; it remains excluded from the sitemap.

After deployment, verify ownership in Google Search Console and Bing Webmaster Tools, then submit `https://rayanfm.net/sitemap.xml`. Inspect `/`, `/en/`, and a program page in Search Console's URL inspection tool. Check that the live HTML and canonical URLs match the deployed files. Check CDN/firewall logs if a crawler receives 403 or 429 responses: robots.txt alone cannot override hosting blocks. No deployment or external sitemap submission is performed by the build.

News articles are served by the CMS Worker and automatically enter the separate, registered `https://rayanfm.net/news/sitemap.xml` once website delivery is confirmed. Their current Arabic and English versions do not require a frontend rebuild or individual sitemap submission. The existing fifteen-minute reporting job announces changed public RSS feeds through Google's WebSub hub; receipt and retry state is stored separately from editorial delivery. This is automatic discovery, while actual crawling and indexing remain Google's decisions. See the [Publishing Center discovery workflow](PUBLISHING_CENTER.md#automatic-announcements-to-google) and [Google's sitemap/WebSub guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap).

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
