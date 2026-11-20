# Search discovery

The production origin is `https://rayanfm.net`. Arabic is published at `/`; English uses `/en/`. Both languages have independent, trailing-slash canonical URLs. The language switch preserves the current page. Legacy `?lang=ar` and `?lang=en` links redirect in the client to the appropriate language URL.

`src/seo/site.ts` is the shared source for canonical URLs, metadata and JSON-LD. Station contact details and social links must match the public contact information. Program names, descriptions and images come from `src/data/programs.json`; only active programs appear in the sitemap.

`src/seo/head.ts` supplies the same search, Open Graph, Twitter, canonical, language-alternate, and safely serialized JSON-LD output to the browser and static renderer. Search descriptions use the concise `seoDescription` / `seoDescriptionEn` program fields; full editorial descriptions remain visible on the page and in its `RadioSeries` data. Main pages have dedicated sharing titles and descriptions in their `ogTitle` / `ogDescription` translations.

Home and Programs include a visible station-program directory with descriptive links to every active program in the current language. These links and their topic hashtags are present in the initial HTML, independently of the YouTube privacy choice. Program detail tags have Arabic and English versions. Station hashtags such as `#إذاعة_الريان`, `#جبل_البازلت`, `#RayanFM`, and `#BasaltMountain` identify relevant topics for visitors and social sharing; they do not replace useful page content or guarantee search rankings. No hidden hashtag lists or meta-keywords tag is added: [Google does not use meta keywords for indexing or ranking](https://developers.google.com/search/docs/crawling-indexing/special-tags).

Every production build uses `scripts/build/prerender.ts` to render the actual Vue page components to HTML for all public routes in both languages. Visitors and crawlers receive the same content. Route CSS is included before JavaScript loads. The client replaces this initial HTML once routing is ready, then updates metadata on navigation. This works with static hosting; the old bot-specific Express rendering server is not required.

The build regenerates `public/sitemap.xml`, `public/llms.txt` and their deployment copies for all canonical pages. Sitemap dates are omitted rather than assigning a misleading fresh date to unchanged pages. `llms.txt` is a convenient content index, not a Google requirement or a guarantee of AI citations.

Run:

```sh
npm run type-check
npm run build
npm run test:seo
npm run test:seo:unit
```

`tests/seo/prerender.test.ts` checks the generated HTML without JavaScript, canonical URLs, reciprocal language links, JSON-LD, route styles, and sitemap coverage. The unit tests cover metadata changes during navigation and language switching. The deployment workflow runs these checks. Do not overwrite `dist/404.html` with the home page; its error response and the client error page must remain non-indexable.

The generated-page checks also verify unique summaries, public program links, social previews, station contact/frequency data, and the fallback's `noindex`. The fallback is crawlable in robots.txt so search engines can read that instruction; it remains excluded from the sitemap.

After deployment, verify ownership in Google Search Console and Bing Webmaster Tools, then submit `https://rayanfm.net/sitemap.xml`. Inspect `/`, `/en/`, and a program page in Search Console's URL inspection tool. Check that the live HTML and canonical URLs match the deployed files. Check CDN/firewall logs if a crawler receives 403 or 429 responses: robots.txt alone cannot override hosting blocks. No deployment or external sitemap submission is performed by the build.

References:

- https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics
- https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
- https://developers.google.com/search/docs/appearance/ai-features
- https://developers.openai.com/api/docs/bots
