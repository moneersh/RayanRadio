import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { SITE_URL, SOCIAL_LINKS, activePrograms, indexablePaths, legacyPageAliases, localizedPath, pageSeo, programPath, setPublishedPrograms, setPublishedOpportunities, setPublishedStaff, setPublishedChairman, activeStaff, staffProfilePath, staffProfileAliasPaths } from '../../src/seo/site';
import { parseProgramsDocument } from '../../src/features/programs/services/programsApi';
import { parseCareersDocument } from '../../src/features/careers/services/careersApi';
import { parseStaffData } from '../../src/features/staff/services/staffApi';
import { parseChairmanMessage } from '../../src/features/about/services/chairmanApi';
import { staffProfileMeta, staffProfileName, staffProfileImage } from '../../shared/staff-profile.mjs';
import { teamDirectoryMeta, TEAM_DIRECTORY_COPY } from '../../shared/team-directory.mjs';
import { latestContentDate } from '../../src/seo/prerender-content';

/** Read-only smoke check: never sends Analytics events or requests private reports. */
export async function checkSeoDeployment(fetcher: typeof fetch = fetch) {
  const failures: string[] = [];
  let pagesChecked = 0;
  let aliasesChecked = 0;
  let redirectsChecked = 0;
  let missingPagesChecked = 0;
  let staffDirectoryModified: string | undefined;
  const request = (pathname: string, redirect: RequestRedirect = 'error') => fetcher(SITE_URL + pathname, {
    signal: AbortSignal.timeout(15000), redirect, credentials: 'omit',
    headers: { 'Cache-Control': 'no-cache' },
  });
  const readIndexable = async (response: Response, pathname: string) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (/\bnoindex\b/i.test(response.headers.get('x-robots-tag') || '') && pathname !== '/404.html') {
      throw new Error('The hosting X-Robots-Tag forbids indexing');
    }
    return response.text();
  };
  const get = async (pathname: string) => readIndexable(await request(pathname), pathname);
  const inspect = async (label: string, action: () => Promise<void>) => {
    try { await action(); } catch (error) {
      failures.push(`${label}: ${error instanceof Error ? error.message : 'Check failed'}`);
    }
  };
  const requireValue = (condition: unknown, message: string) => {
    if (!condition) throw new Error(message);
  };
  const metaForbidsIndexing = (document: Document) => [...document.querySelectorAll('meta[name]')].some(meta =>
    /^(?:robots|googlebot|bingbot)$/i.test(meta.getAttribute('name') || '')
      && /\bnoindex\b/i.test(meta.getAttribute('content') || ''));
  const requireMissingPage = (html: string, header = '') => {
    const dom = new JSDOM(html);
    try {
      const document = dom.window.document;
      requireValue(metaForbidsIndexing(document) || /\bnoindex\b/i.test(header), 'Missing page must remain noindex');
      requireValue(![...document.querySelectorAll('meta[http-equiv]')].some(meta =>
        /^refresh$/i.test(meta.getAttribute('http-equiv') || '')), 'Missing page must not redirect with a meta refresh');
      requireValue(![...document.querySelectorAll('script:not([src])')].some(script =>
        /\blocation\s*(?:\.\s*(?:replace|assign)\s*\(|(?:\.\s*href)?\s*=)/.test(script.textContent || '')),
      'Missing page must not redirect with an inline script');
    } finally { dom.window.close(); }
  };

  // Inspect the public content serving this deployment's current pages.
  // A missing or invalid read is a failure, never a reason to reuse a local
  // seed or content registry left by a previous check in this process.
  setPublishedPrograms([]);
  setPublishedOpportunities([]);
  setPublishedStaff([]);
  setPublishedChairman(null);
  await inspect('/programs-snapshot.json', async () => {
    const response = await request('/programs-snapshot.json');
    requireValue(response.ok, `HTTP ${response.status}`);
    try {
      const snapshot: unknown = await response.json();
      setPublishedPrograms(parseProgramsDocument(snapshot).programs);
    } catch { throw new Error('Invalid published program snapshot'); }
  });
  await inspect('/api/careers', async () => {
    const response = await request('/api/careers');
    requireValue(response.ok, `HTTP ${response.status}`);
    try { setPublishedOpportunities(parseCareersDocument(await response.json()).opportunities); }
    catch { throw new Error('Invalid published careers document'); }
  });
  await inspect('/staff-snapshot.json', async () => {
    const response = await request('/staff-snapshot.json');
    requireValue(response.ok, `HTTP ${response.status}`);
    try {
      const data = parseStaffData(await response.json());
      setPublishedStaff(data.members);
      staffDirectoryModified = latestContentDate([data.metadata.lastUpdated, ...data.members.map(member => member.updatedAt)]);
    }
    catch { throw new Error('Invalid published staff document'); }
  });
  await inspect('/api/public/chairman-message', async () => {
    const response = await request('/api/public/chairman-message');
    requireValue(response.ok, `HTTP ${response.status}`);
    try { setPublishedChairman(parseChairmanMessage(await response.json())); }
    catch { throw new Error('Invalid published chairman document'); }
  });
  const pages = indexablePaths.flatMap(route => (['ar', 'en'] as const).map(locale => ({ route, locale })));
  const aliases = [
    ...activePrograms.flatMap(program => (['ar', 'en'] as const).map(locale => ({
      path: `${locale === 'en' ? '/en' : ''}/programs/${program.id}/`, target: programPath(program), locale, canRedirect: true,
    }))),
    ...activeStaff.flatMap(member => (['ar', 'en'] as const).flatMap(locale => staffProfileAliasPaths(member, locale).map(path => ({
      path, target: staffProfilePath(member).replace(/\/$/, ''), locale, canRedirect: true,
    })))),
    ...legacyPageAliases.map(alias => ({ ...alias, canRedirect: true })),
  ];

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
          requireValue(!metaForbidsIndexing(document), 'Page forbids indexing');
          for (const alternate of expected.alternates) {
            requireValue(document.querySelector(`link[rel="alternate"][hreflang="${alternate.hreflang}"]`)?.getAttribute('href') === alternate.href, `Incorrect ${alternate.hreflang} alternate`);
          }
          requireValue(document.querySelector('meta[property="og:url"]')?.getAttribute('content') === expected.url, 'Incorrect social sharing URL');
          requireValue(document.querySelector('meta[property="og:image"]')?.getAttribute('content') === expected.image, 'Incorrect social sharing image');
          const member = activeStaff.find(member => item.route === staffProfilePath(member).replace(/\/$/, ''));
          const visible = document.querySelector('main')?.textContent?.trim() || '';
          requireValue(member ? visible.includes(staffProfileName(member, item.locale)) : visible.length > 100, 'Page content is unavailable before JavaScript');
          const schemas = [...document.querySelectorAll('script[type="application/ld+json"]')]
            .flatMap(script => JSON.parse(script.textContent || '{}')['@graph'] || []);
          if (member) {
            const profile = schemas.find(entity => entity['@type'] === 'ProfilePage');
            const person = schemas.find(entity => entity['@type'] === 'Person');
            const expectedProfile = staffProfileMeta(member, item.locale).graph;
            requireValue(profile && person && profile.mainEntity?.['@id'] === person['@id']
              && person.name === staffProfileName(member, item.locale), 'ProfilePage must identify the published employee');
            for (const entity of expectedProfile) {
              const current = schemas.find(item => item['@id'] === entity['@id']);
              for (const [key, value] of Object.entries(entity)) requireValue(JSON.stringify(current?.[key]) === JSON.stringify(value), 'Staff profile metadata does not match the public CMS record');
            }
            requireValue(document.querySelector('meta[property="og:type"]')?.getAttribute('content') === 'profile', 'Staff sharing type must be a profile');
            requireValue(staffProfileImage(member) ? person.image === staffProfileImage(member) : !person.image, 'Only a published portrait may be the Person image');
          }
          if (item.route === '/team') {
            const expectedGraph = teamDirectoryMeta(activeStaff, item.locale).graph;
            for (const entity of expectedGraph) {
              const current = schemas.find(item => item['@id'] === entity['@id']);
              for (const [key, value] of Object.entries(entity)) requireValue(JSON.stringify(current?.[key]) === JSON.stringify(value), 'Team directory metadata must describe the current published roster');
            }
            requireValue(document.querySelector('h1')?.textContent?.trim() === TEAM_DIRECTORY_COPY[item.locale].heading, 'Team directory heading is incorrect');
            const links = [...document.querySelectorAll('main a[href]')].map(link => new URL(link.getAttribute('href')!, expected.url))
              .filter(link => link.origin === SITE_URL && /^\/(?:en\/)?team\/[^/]+\/$/.test(link.pathname));
            const locations = new Set(links.map(link => link.pathname));
            requireValue(locations.size === activeStaff.length && activeStaff.every(member => locations.has(staffProfilePath(member, item.locale))), 'Team directory must link every active canonical profile before JavaScript');
          }
          const station = schemas.find(entity => entity['@type'] === 'RadioStation');
          if (station || !member && item.route !== '/team') requireValue(station && SOCIAL_LINKS.every(link => station.sameAs?.includes(link)), 'Official channel profiles are missing from station metadata');
          requireValue([...document.querySelectorAll('script[src]')].some(script => {
            const source = new URL(script.getAttribute('src')!, expected.url);
            return source.hostname === 'www.googletagmanager.com' && source.pathname === '/gtm.js' && source.searchParams.get('id') === 'GTM-K5H322X8';
          }) || [...document.querySelectorAll('script[data-analytics-bootstrap]')].some(script => script.textContent?.includes('https://www.googletagmanager.com/gtm.js?id=GTM-K5H322X8') && script.textContent?.includes('__RAYAN_HR_PRIVATE__')), 'Expected Google Tag Manager container is missing');
          pagesChecked++;
        } finally { dom.window.close(); }
      });
    }
  }));
  for (const alias of aliases) {
    await inspect(alias.path, async () => {
      const expected = pageSeo(alias.target, alias.locale);
      const response = await request(alias.path, 'manual');
      if (alias.canRedirect && response.status >= 300 && response.status < 400) {
        requireValue(response.status === 301 || response.status === 308, 'Expected a permanent program alias redirect');
        const location = response.headers.get('location');
        requireValue(location && new URL(location, SITE_URL + alias.path).href === expected.url, 'Incorrect program alias redirect destination');
        // The canonical destination is checked independently above. Redirect
        // responses do not need indexable HTML or indexable source headers.
        aliasesChecked++;
        return;
      }
      const dom = new JSDOM(await readIndexable(response, alias.path));
      try {
        const document = dom.window.document;
        requireValue(document.querySelectorAll('link[rel="canonical"]').length === 1
          && document.querySelector('link[rel="canonical"]')?.getAttribute('href') === expected.url, 'Incorrect alias canonical URL');
        requireValue(!metaForbidsIndexing(document), 'Alias forbids indexing');
        requireValue(document.documentElement.lang === alias.locale, 'Incorrect alias document language');
        requireValue(document.querySelectorAll('title').length === 1 && document.title === expected.title, 'Incorrect alias page title');
        const staffMember = activeStaff.find(member => alias.target === staffProfilePath(member).replace(/\/$/, ''));
        const visible = document.querySelector('main')?.textContent?.trim() || '';
        requireValue((staffMember ? visible.includes(staffProfileName(staffMember, alias.locale)) : visible.length > 100)
          && !!document.querySelector('h1')?.textContent?.trim(), 'Alias content is unavailable before JavaScript');
        aliasesChecked++;
      } finally { dom.window.close(); }
    });
  }
  for (const pathname of ['/about', '/programs']) {
    await inspect(pathname, async () => {
      const response = await request(pathname, 'manual');
      requireValue(response.status === 301 || response.status === 308, 'Expected a permanent HTTP redirect');
      const location = response.headers.get('location');
      const expectedUrl = SITE_URL + localizedPath(pathname, 'ar');
      requireValue(location && new URL(location, SITE_URL + pathname).href === expectedUrl, 'Incorrect redirect destination');
      // The canonical-page checks above independently require this destination
      // to return readable, indexable content without another redirect.
      redirectsChecked++;
    });
  }
  for (const pathname of ['/kcy2/', '/seo-check-missing-page/']) {
    await inspect(pathname, async () => {
      const response = await request(pathname, 'manual');
      requireValue(response.status === 404, `Expected HTTP 404, received ${response.status}`);
      requireMissingPage(await response.text(), response.headers.get('x-robots-tag') || '');
      missingPagesChecked++;
    });
  }
  await inspect('/robots.txt', async () => {
    const robots = await get('/robots.txt');
    requireValue(robots.split(/\r?\n/).some(line => /^sitemap:\s*https:\/\/rayanfm\.net\/sitemap\.xml\s*$/i.test(line)), 'Sitemap is not advertised');
    requireValue(robots.split(/\r?\n/).some(line => /^sitemap:\s*https:\/\/rayanfm\.net\/news\/sitemap\.xml\s*$/i.test(line)), 'Live news sitemap is not advertised');
    requireValue(robots.split(/\r?\n/).some(line => /^sitemap:\s*https:\/\/rayanfm\.net\/programs-sitemap\.xml\s*$/i.test(line)), 'Live program sitemap is not advertised');
    for (const feed of ['/careers-sitemap.xml', '/team/sitemap.xml', '/content-updates.xml', '/content-updates.xml?lang=en']) {
      requireValue(robots.split(/\r?\n/).some(line => line.trim().toLowerCase() === `sitemap: ${SITE_URL}${feed}`.toLowerCase()), `Live discovery source is not advertised: ${feed}`);
    }
  });
  await inspect('/programs-sitemap.xml', async () => {
    const dom = new JSDOM(await get('/programs-sitemap.xml'), { contentType: 'application/xml' });
    try {
      const document = dom.window.document;
      const namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9';
      const imageNamespace = 'http://www.google.com/schemas/sitemap-image/1.1';
      const alternateNamespace = 'http://www.w3.org/1999/xhtml';
      requireValue(document.documentElement.localName === 'urlset' && document.documentElement.namespaceURI === namespace, 'Program sitemap must be a sitemap XML urlset');
      const entries = [...document.getElementsByTagNameNS(namespace, 'url')];
      const expected = activePrograms.flatMap(program => (['ar', 'en'] as const).map(locale => ({ program, seo: pageSeo(programPath(program), locale) })));
      const locations = entries.map(entry => entry.getElementsByTagNameNS(namespace, 'loc')[0]?.textContent || '');
      requireValue(locations.length === expected.length && new Set(locations).size === locations.length
        && expected.every(item => locations.includes(item.seo.url)), 'Program sitemap must contain exactly the published localized program URLs');
      for (const { program, seo } of expected) {
        const entry = entries[locations.indexOf(seo.url)];
        requireValue(entry.getElementsByTagNameNS(namespace, 'loc').length === 1, 'Program sitemap entry has duplicate canonical URLs');
        const images = [...entry.getElementsByTagNameNS(imageNamespace, 'loc')];
        requireValue(images.length === 1 && images[0].textContent === seo.image, 'Program sitemap has missing or incorrect artwork');
        const alternates = [...entry.getElementsByTagNameNS(alternateNamespace, 'link')];
        requireValue(alternates.length === seo.alternates.length && seo.alternates.every(alternate => alternates.some(link =>
          link.getAttribute('rel') === 'alternate' && link.getAttribute('hreflang') === alternate.hreflang
            && link.getAttribute('href') === alternate.href)), 'Program sitemap has missing or incorrect language alternates');
        const lastmods = [...entry.getElementsByTagNameNS(namespace, 'lastmod')];
        const savedUpdate = program.updatedAt ? Date.parse(program.updatedAt) : NaN;
        const hasSavedUpdate = Number.isFinite(savedUpdate) && savedUpdate <= Date.now();
        const lastmod = lastmods[0]?.textContent || '';
        requireValue(hasSavedUpdate
          ? lastmods.length === 1 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(lastmod) && Date.parse(lastmod) === savedUpdate
          : lastmods.length === 0, 'Program sitemap lastmod must match the saved program update time');
      }
    } finally { dom.window.close(); }
  });
  await inspect('/team/sitemap.xml', async () => {
    // A sitemap can carry noindex without blocking the profile pages it describes.
    const response = await request('/team/sitemap.xml');
    requireValue(response.ok, `HTTP ${response.status}`);
    const dom = new JSDOM(await response.text(), { contentType: 'application/xml' });
    try {
      const document = dom.window.document;
      const namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9';
      const imageNamespace = 'http://www.google.com/schemas/sitemap-image/1.1';
      const alternateNamespace = 'http://www.w3.org/1999/xhtml';
      requireValue(document.documentElement.localName === 'urlset' && document.documentElement.namespaceURI === namespace, 'Team sitemap must be a sitemap XML urlset');
      const entries = [...document.getElementsByTagNameNS(namespace, 'url')];
      const expected = [
        ...(['ar', 'en'] as const).map(locale => ({ member: null, seo: teamDirectoryMeta(activeStaff, locale) })),
        ...activeStaff.flatMap(member => (['ar', 'en'] as const).map(locale => ({ member, seo: staffProfileMeta(member, locale) }))),
      ];
      const locations = entries.map(entry => entry.getElementsByTagNameNS(namespace, 'loc')[0]?.textContent || '');
      requireValue(locations.length === expected.length && new Set(locations).size === locations.length
        && expected.every(item => locations.includes(item.seo.url)), 'Team sitemap must contain exactly the published canonical name URLs');
      for (const { member, seo } of expected) {
        const entry = entries[locations.indexOf(seo.url)];
        const images = [...entry.getElementsByTagNameNS(imageNamespace, 'loc')];
        const portrait = member ? staffProfileImage(member) : '';
        requireValue(portrait ? images.length === 1 && images[0].textContent === portrait : images.length === 0, 'Team sitemap must use only the published portrait');
        const alternates = [...entry.getElementsByTagNameNS(alternateNamespace, 'link')];
        requireValue(alternates.length === seo.alternates.length && seo.alternates.every(alternate => alternates.some(link =>
          link.getAttribute('rel') === 'alternate' && link.getAttribute('hreflang') === alternate.hreflang
            && link.getAttribute('href') === alternate.href)), 'Team sitemap has incorrect language alternates');
        const lastmods = [...entry.getElementsByTagNameNS(namespace, 'lastmod')];
        const savedUpdate = member ? member.updatedAt ? Date.parse(member.updatedAt) : NaN : staffDirectoryModified ? Date.parse(staffDirectoryModified) : NaN;
        const hasSavedUpdate = Number.isFinite(savedUpdate) && savedUpdate <= Date.now();
        const lastmod = lastmods[0]?.textContent || '';
        requireValue(hasSavedUpdate ? lastmods.length === 1 && /^\d{4}-\d{2}-\d{2}T/.test(lastmod) && Date.parse(lastmod) === savedUpdate
          : lastmods.length === 0, 'Team sitemap lastmod must match the saved profile update time');
      }
    } finally { dom.window.close(); }
  });
  await inspect('/sitemap.xml', async () => {
    const dom = new JSDOM(await get('/sitemap.xml'), { contentType: 'application/xml' });
    try {
      const locations = [...dom.window.document.querySelectorAll('url > loc')].map(node => node.textContent);
      requireValue(locations.length === pages.length + 2 && new Set(locations).size === locations.length, 'Sitemap has missing or duplicate pages');
      requireValue(pages.every(({ route, locale }) => locations.includes(SITE_URL + localizedPath(route, locale))), 'Sitemap does not cover every canonical page');
      requireValue(locations.includes(`${SITE_URL}/news/`), 'Sitemap does not include the live news archive');
      requireValue(locations.includes(`${SITE_URL}/news/?lang=en`), 'Sitemap does not include the English news archive');
      for (const locale of ['ar', 'en'] as const) {
        const seo = teamDirectoryMeta(activeStaff, locale);
        const entry = [...dom.window.document.querySelectorAll('url')].find(item => item.querySelector('loc')?.textContent === seo.url);
        const alternates = entry?.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link');
        requireValue(alternates?.length === seo.alternates.length && seo.alternates.every(alternate => [...alternates].some(link =>
          link.getAttribute('rel') === 'alternate' && link.getAttribute('hreflang') === alternate.hreflang && link.getAttribute('href') === alternate.href)), 'Team directory sitemap has incorrect language alternates');
        if (staffDirectoryModified) {
          const modified = entry?.querySelector('lastmod')?.textContent || '';
          requireValue(/^\d{4}-\d{2}-\d{2}T/.test(modified) && Date.parse(modified) >= Date.parse(staffDirectoryModified)
            && Date.parse(modified) <= Date.now(), 'Team directory sitemap must retain the saved roster modification time');
        }
      }
      for (const member of activeStaff) for (const locale of ['ar', 'en'] as const) {
        const seo = staffProfileMeta(member, locale);
        const entry = [...dom.window.document.querySelectorAll('url')].find(item => item.querySelector('loc')?.textContent === seo.url);
        const alternates = entry?.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link');
        requireValue(alternates?.length === seo.alternates.length && seo.alternates.every(alternate => [...alternates].some(link =>
          link.getAttribute('rel') === 'alternate' && link.getAttribute('hreflang') === alternate.hreflang && link.getAttribute('href') === alternate.href)), 'Staff sitemap profile has incorrect language alternates');
        const portraits = entry?.getElementsByTagNameNS('http://www.google.com/schemas/sitemap-image/1.1', 'loc');
        const image = staffProfileImage(member);
        requireValue(image ? portraits?.length === 1 && portraits[0].textContent === image : portraits?.length === 0, 'Staff sitemap must use only the published portrait');
        if (member.updatedAt && Number.isFinite(Date.parse(member.updatedAt)) && Date.parse(member.updatedAt) <= Date.now()) {
          const modified = entry?.querySelector('lastmod')?.textContent || '';
          requireValue(/^\d{4}-\d{2}-\d{2}T/.test(modified) && Date.parse(modified) >= Date.parse(member.updatedAt)
            && Date.parse(modified) <= Date.now(), 'Staff sitemap must retain the saved profile modification time');
        }
      }
      for (const location of [`${SITE_URL}/news/`, `${SITE_URL}/news/?lang=en`]) {
        const entry = [...dom.window.document.querySelectorAll('url')].find(item => item.querySelector('loc')?.textContent === location);
        const alternates = entry?.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link');
        requireValue(alternates?.length === 3 && [...alternates].some(link => link.getAttribute('hreflang') === 'en' && link.getAttribute('href') === `${SITE_URL}/news/?lang=en`)
          && [...alternates].some(link => link.getAttribute('hreflang') === 'ar' && link.getAttribute('href') === `${SITE_URL}/news/`)
          && [...alternates].some(link => link.getAttribute('hreflang') === 'x-default' && link.getAttribute('href') === `${SITE_URL}/news/`), 'News sitemap archives have incorrect language alternates');
      }
    } finally { dom.window.close(); }
  });
  await inspect('/404.html', async () => {
    requireMissingPage(await get('/404.html'));
  });
  return { origin: SITE_URL, pagesChecked, expectedPages: pages.length, aliasesChecked, expectedAliases: aliases.length, redirectsChecked, missingPagesChecked, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await checkSeoDeployment();
  for (const failure of result.failures) process.stderr.write(`${failure}\n`);
  process.stdout.write(`SEO deployment check: ${result.pagesChecked}/${result.expectedPages} localized pages passed at ${result.origin}.\n`);
  process.stdout.write(`Legacy aliases: ${result.aliasesChecked}/${result.expectedAliases}; permanent redirects: ${result.redirectsChecked}/2; missing-page responses: ${result.missingPagesChecked}/2.\n`);
  process.stdout.write('This checks public HTML and tag installation; it does not confirm Google indexing or private Analytics ingestion.\n');
  if (result.failures.length) process.exitCode = 1;
}
