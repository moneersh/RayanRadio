# Search discovery

The production origin is `https://rayanfm.net`. Arabic is published at `/`; English uses `/en/`. Both languages have independent, trailing-slash canonical URLs. The language switch preserves the current page. Legacy `?lang=ar` and `?lang=en` links redirect in the client to the appropriate language URL.

`src/seo/site.ts` is the shared source for canonical URLs, metadata and JSON-LD. Station contact details and social links must match the public contact information. Program names, descriptions and images come from `src/data/programs.json`; only active programs appear in the sitemap.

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

`seo:deployment:check` is a read-only check of the published site: it inspects every canonical page in both languages, the sitemap, robots.txt, the non-indexable fallback, and the Google tag installation. It does not send tracking events. CMS/catalog readiness is verified separately. A passing local build does not prove that the edited source has been deployed or that Google has indexed it. Private Analytics reports and Search Console ownership also require their separate authenticated access.

The generated-page checks also verify unique summaries, public program links, social previews, station contact/frequency data, and the fallback's `noindex`. The fallback is crawlable in robots.txt so search engines can read that instruction; it remains excluded from the sitemap.

After deployment, verify ownership in Google Search Console and Bing Webmaster Tools, then submit `https://rayanfm.net/sitemap.xml`. Inspect `/`, `/en/`, and a program page in Search Console's URL inspection tool. Check that the live HTML and canonical URLs match the deployed files. Check CDN/firewall logs if a crawler receives 403 or 429 responses: robots.txt alone cannot override hosting blocks. No deployment or external sitemap submission is performed by the build.

References:

- https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics
- https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
- https://developers.google.com/search/docs/appearance/ai-features
- https://developers.openai.com/api/docs/bots
