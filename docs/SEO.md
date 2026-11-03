# Search discovery

The production origin is `https://rayanfm.net`. Arabic is published at `/`; English uses `/en/`. Both languages have independent, trailing-slash canonical URLs. The language switch preserves the current page. Legacy `?lang=ar` and `?lang=en` links redirect in the client to the appropriate language URL.

`src/seo/site.ts` is the shared source for canonical URLs, metadata and JSON-LD. Station contact details and social links must match the public contact information. Program names, descriptions and images come from `public/data/programs.json`; only active programs appear in the sitemap.

Every production build renders the actual Vue page components to HTML for all public routes in both languages. Visitors and crawlers receive the same content. Route CSS is included before JavaScript loads. The client replaces this initial HTML once routing is ready, then updates metadata on navigation. This works with static hosting; the old bot-specific Express rendering server is not required.

The build regenerates `public/sitemap.xml`, `public/llms.txt` and their deployment copies. There are currently 26 canonical pages. Sitemap dates are omitted rather than assigning a misleading fresh date to unchanged pages. `llms.txt` is a convenient content index, not a Google requirement or a guarantee of AI citations.

Run:

```sh
npm run type-check
npm run build
npm run test:seo
npm run test:seo:unit
```

The tests check HTML content without JavaScript, canonical URLs, reciprocal language links, JSON-LD, route styles, sitemap coverage, metadata changes during navigation, and language switching. The deployment workflow runs these checks. Do not overwrite `dist/404.html` with the home page; its error response and the client error page must remain non-indexable.

After deployment, verify ownership in Google Search Console and Bing Webmaster Tools, then submit `https://rayanfm.net/sitemap.xml`. Inspect `/`, `/en/`, and a program page in Search Console's URL inspection tool. Check that the live HTML and canonical URLs match the deployed files. Check CDN/firewall logs if a crawler receives 403 or 429 responses: robots.txt alone cannot override hosting blocks. No deployment or external sitemap submission is performed by the build.

References:

- https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics
- https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
- https://developers.google.com/search/docs/appearance/ai-features
- https://developers.openai.com/api/docs/bots
