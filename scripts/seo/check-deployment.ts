import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { SITE_URL, SOCIAL_LINKS, indexablePaths, localizedPath, pageSeo } from '../../src/seo/site';

/** Read-only smoke check: never sends Analytics events or requests private reports. */
export async function checkSeoDeployment(fetcher: typeof fetch = fetch) {
  const failures: string[] = [];
  const pages = indexablePaths.flatMap(route => (['ar', 'en'] as const).map(locale => ({ route, locale })));
  let pagesChecked = 0;
  const get = async (pathname: string) => {
    const response = await fetcher(SITE_URL + pathname, {
      signal: AbortSignal.timeout(15000), redirect: 'error', credentials: 'omit',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (/\bnoindex\b/i.test(response.headers.get('x-robots-tag') || '') && pathname !== '/404.html') {
      throw new Error('The hosting X-Robots-Tag forbids indexing');
    }
    return response.text();
  };
  const inspect = async (label: string, action: () => Promise<void>) => {
    try { await action(); } catch (error) {
      failures.push(`${label}: ${error instanceof Error ? error.message : 'Check failed'}`);
    }
  };
  const requireValue = (condition: unknown, message: string) => {
    if (!condition) throw new Error(message);
  };

  // Bound requests to four at a time, including all localized program pages.
  const queue = [...pages];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const item = queue.shift()!;
      const pathname = localizedPath(item.route, item.locale);
      await inspect(pathname, async () => {
        const expected = pageSeo(item.route, item.locale);
        const dom = new JSDOM(await get(pathname));
        try {
          const document = dom.window.document;
          requireValue(document.documentElement.lang === item.locale, 'Incorrect document language');
          requireValue(document.querySelectorAll('title').length === 1 && document.title === expected.title, 'Missing, stale, or duplicate page title');
          requireValue(document.querySelectorAll('meta[name="description"]').length === 1
            && document.querySelector('meta[name="description"]')?.getAttribute('content') === expected.description, 'Missing, stale, or duplicate description');
          requireValue(document.querySelectorAll('link[rel="canonical"]').length === 1
            && document.querySelector('link[rel="canonical"]')?.getAttribute('href') === expected.url, 'Incorrect canonical URL');
          requireValue(!/\bnoindex\b/i.test(document.querySelector('meta[name="robots"]')?.getAttribute('content') || ''), 'Page forbids indexing');
          for (const alternate of expected.alternates) {
            requireValue(document.querySelector(`link[rel="alternate"][hreflang="${alternate.hreflang}"]`)?.getAttribute('href') === alternate.href, `Incorrect ${alternate.hreflang} alternate`);
          }
          requireValue(document.querySelector('meta[property="og:url"]')?.getAttribute('content') === expected.url, 'Incorrect social sharing URL');
          requireValue(document.querySelector('meta[property="og:image"]')?.getAttribute('content') === expected.image, 'Incorrect social sharing image');
          requireValue((document.querySelector('main')?.textContent?.trim().length || 0) > 100, 'Page content is unavailable before JavaScript');
          const schemas = [...document.querySelectorAll('script[type="application/ld+json"]')]
            .flatMap(script => JSON.parse(script.textContent || '{}')['@graph'] || []);
          const station = schemas.find(entity => entity['@type'] === 'RadioStation');
          requireValue(station && SOCIAL_LINKS.every(link => station.sameAs?.includes(link)), 'Official channel profiles are missing from station metadata');
          requireValue([...document.querySelectorAll('script[src]')].some(script => {
            const source = new URL(script.getAttribute('src')!, expected.url);
            return source.hostname === 'www.googletagmanager.com' && source.pathname === '/gtm.js' && source.searchParams.get('id') === 'GTM-K5H322X8';
          }), 'Expected Google Tag Manager container is missing');
          pagesChecked++;
        } finally { dom.window.close(); }
      });
    }
  }));
  await inspect('/robots.txt', async () => {
    const robots = await get('/robots.txt');
    requireValue(robots.split(/\r?\n/).some(line => /^sitemap:\s*https:\/\/rayanfm\.net\/sitemap\.xml\s*$/i.test(line)), 'Sitemap is not advertised');
  });
  await inspect('/sitemap.xml', async () => {
    const dom = new JSDOM(await get('/sitemap.xml'), { contentType: 'application/xml' });
    try {
      const locations = [...dom.window.document.querySelectorAll('url > loc')].map(node => node.textContent);
      requireValue(locations.length === pages.length && new Set(locations).size === locations.length, 'Sitemap has missing or duplicate pages');
      requireValue(pages.every(({ route, locale }) => locations.includes(SITE_URL + localizedPath(route, locale))), 'Sitemap does not cover every canonical page');
    } finally { dom.window.close(); }
  });
  await inspect('/404.html', async () => {
    const dom = new JSDOM(await get('/404.html'));
    try {
      requireValue(/\bnoindex\b/i.test(dom.window.document.querySelector('meta[name="robots"]')?.getAttribute('content') || ''), 'Fallback page must remain noindex');
    } finally { dom.window.close(); }
  });
  return { origin: SITE_URL, pagesChecked, expectedPages: pages.length, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await checkSeoDeployment();
  for (const failure of result.failures) process.stderr.write(`${failure}\n`);
  process.stdout.write(`SEO deployment check: ${result.pagesChecked}/${result.expectedPages} localized pages passed at ${result.origin}.\n`);
  process.stdout.write('This checks public HTML and tag installation; it does not confirm Google indexing or private Analytics ingestion.\n');
  if (result.failures.length) process.exitCode = 1;
}
