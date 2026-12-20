import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { checkSeoDeployment } from '../../scripts/seo/check-deployment';
import { SITE_URL, legacyPageAliases, activeChairman, setPublishedChairman, setPublishedPrograms, setPublishedOpportunities, setPublishedStaff, staffProfilePath, staffProfileAliasPaths } from '../../src/seo/site';
import { parseProgramsDocument } from '../../src/features/programs/services/programsApi';
import { parseCareersDocument } from '../../src/features/careers/services/careersApi';
import { parseStaffData } from '../../src/features/staff/services/staffApi';
import { parseChairmanMessage } from '../../src/features/about/services/chairmanApi';

const snapshot: unknown = JSON.parse(await readFile('dist/programs-snapshot.json', 'utf8'));
const buildPrograms = snapshot === null ? [] : parseProgramsDocument(snapshot).programs;
setPublishedPrograms(buildPrograms);
const careersSnapshot = parseCareersDocument(JSON.parse(await readFile('dist/careers-snapshot.json', 'utf8')));
setPublishedOpportunities(careersSnapshot.opportunities);
const staffSnapshot = parseStaffData(JSON.parse(await readFile('dist/staff-snapshot.json', 'utf8')));
const buildStaff = staffSnapshot.members.filter(member => member.active !== false);
setPublishedStaff(buildStaff);
const chairmanFromDist = async (locale: 'ar' | 'en') => {
  const html = await readFile(path.join('dist', locale === 'en' ? 'en' : '', 'about/chairman-message/index.html'), 'utf8');
  const document = new JSDOM(html).window.document;
  const schema = JSON.parse(document.querySelector('script[type="application/ld+json"]')!.textContent!);
  const article = schema['@graph'].find((item: Record<string, unknown>) => item['@type'] === 'Article');
  return {
    description: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
    name: article.author.name,
    photo: document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '',
    published: document.querySelector('meta[property="article:published_time"]')?.getAttribute('content') || '',
    modified: document.querySelector('meta[property="article:modified_time"]')?.getAttribute('content') || '',
  };
};
const arChairman = await chairmanFromDist('ar');
const enChairman = await chairmanFromDist('en');
const chairmanDocument = { message: {
  status: 'published',
  name_ar: arChairman.name, name_en: enChairman.name,
  message_ar: arChairman.description + 'x', message_en: enChairman.description + 'x',
  photo_url: enChairman.photo, published_at: enChairman.published,
  first_published_at: enChairman.published, last_published_at: enChairman.modified,
  created_at: null, version: 1, updated_at: enChairman.modified,
} };
const publishedChairman = parseChairmanMessage(chairmanDocument)!;
const staffAliasCount = buildStaff.flatMap(member => ['ar', 'en'].flatMap(locale => staffProfileAliasPaths(member, locale))).length;

function builtSite(change?: (pathname: string, html: string) => { body?: string; headers?: Record<string, string>; status?: number }) {
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const pathname = decodeURIComponent(url.pathname);
    let body = '';
    let status = 200;
    let headers: Record<string, string> = {};
    try {
      if (pathname === '/api/public/chairman-message') {
        body = JSON.stringify(chairmanDocument);
      } else {
        const filename = pathname === '/staff-snapshot.json' ? 'dist/staff-snapshot.json' : pathname === '/api/careers' ? 'dist/careers-snapshot.json' : path.join('dist', pathname, pathname.endsWith('/') ? 'index.html' : '');
        if ((await stat(filename)).isDirectory()) {
          status = 301;
          headers.Location = SITE_URL + url.pathname + '/';
        } else {
          body = await readFile(filename, 'utf8');
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      status = 404;
      body = await readFile(path.join('dist', '404.html'), 'utf8');
    }
    const changed = change?.(pathname, body);
    status = changed?.status ?? status;
    headers = { ...headers, ...changed?.headers };
    if ([301, 302, 303, 307, 308].includes(status) && init?.redirect === 'error') throw new TypeError('Unexpected HTTP redirect');
    return new Response(changed?.body ?? body, { status, headers });
  };
  return fetcher;
}

function changeXml(xml: string, change: (document: Document) => void) {
  const dom = new JSDOM(xml, { contentType: 'application/xml' });
  try {
    change(dom.window.document);
    return dom.serialize();
  } finally { dom.window.close(); }
}

test('public deployment smoke check accepts the complete generated site', async () => {
  // A fresh CLI process has no chairman registry preloaded by a previous build.
  setPublishedChairman(null);
  const result = await checkSeoDeployment(builtSite());
  assert.equal(result.pagesChecked, result.expectedPages);
  assert.equal(result.aliasesChecked, buildPrograms.length * 2 + legacyPageAliases.length + staffAliasCount);
  assert.equal(result.aliasesChecked, result.expectedAliases);
  assert.equal(result.redirectsChecked, 2);
  assert.equal(result.missingPagesChecked, 2);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(activeChairman.value, publishedChairman);
});

test('public deployment check identifies a wrong canonical on one localized page', async () => {
  const result = await checkSeoDeployment(builtSite((pathname, html) => pathname === '/en/about/'
    ? { body: html.replace(/(<link[^>]*rel="canonical"[^>]*href=")[^"]+/, '$1https://wrong.example/') }
    : {}));
  assert.equal(result.pagesChecked, result.expectedPages - 1);
  assert.deepEqual(result.failures, ['/en/about/: Incorrect canonical URL']);
});

test('public deployment check rejects News sitemap language alternates that drop the English archive', async () => {
  const result = await checkSeoDeployment(builtSite((pathname, html) => pathname === '/sitemap.xml' ? { body: changeXml(html, document => {
    for (const link of document.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')) {
      if (link.getAttribute('href') === `${SITE_URL}/news/?lang=en`) link.setAttribute('href', `${SITE_URL}/news/`);
    }
  }) } : {}));
  assert.ok(result.failures.includes('/sitemap.xml: News sitemap archives have incorrect language alternates'));
});

test('public deployment check catches a hosting noindex header even with valid page metadata', async () => {
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/contact/'
    ? { headers: { 'X-Robots-Tag': 'noindex' } }
    : {}));
  assert.equal(result.pagesChecked, result.expectedPages - 1);
  assert.deepEqual(result.failures, ['/contact/: The hosting X-Robots-Tag forbids indexing']);
});

test('public deployment check catches an incorrect canonical on a discovered internal-ID alias', { skip: !buildPrograms.length }, async () => {
  const alias = `/programs/${buildPrograms[0].id}/`;
  const result = await checkSeoDeployment(builtSite((pathname, html) => pathname === alias
    ? { body: html.replace(/(<link[^>]*rel="canonical"[^>]*href=")[^"]+/, `$1${SITE_URL}${alias}`) }
    : {}));
  assert.equal(result.pagesChecked, result.expectedPages);
  assert.equal(result.aliasesChecked, result.expectedAliases - 1);
  assert.deepEqual(result.failures, [`${alias}: Incorrect alias canonical URL`]);
});

test('public deployment check accepts permanent program alias redirects without indexing their source', { skip: !buildPrograms.length }, async () => {
  for (const status of [301, 308]) {
    const requests: string[] = [];
    const aliases = new Map(buildPrograms.flatMap(program => [
      [`/programs/${program.id}/`, `/programs/${program.slug}/`],
      [`/en/programs/${program.id}/`, `/en/programs/${program.slug}/`],
    ]));
    const serve = builtSite(pathname => aliases.has(pathname)
      ? { status, body: '', headers: { Location: aliases.get(pathname)!, 'X-Robots-Tag': 'noindex' } }
      : {});
    const result = await checkSeoDeployment(async (input, init) => {
      requests.push(new URL(String(input)).pathname);
      return serve(input, init);
    });
    assert.equal(result.aliasesChecked, result.expectedAliases);
    assert.deepEqual(result.failures, []);
    for (const target of aliases.values()) assert.equal(requests.filter(pathname => pathname === target).length, 1);
  }
});

test('public deployment check rejects temporary, missing, and wrong program alias redirect destinations', { skip: !buildPrograms.length }, async () => {
  const program = buildPrograms[0];
  const alias = `/programs/${program.id}/`;
  const cases: { status: number; headers: Record<string, string>; message: string }[] = [
    { status: 302, headers: { Location: `/programs/${program.slug}/` }, message: 'Expected a permanent program alias redirect' },
    { status: 307, headers: { Location: `/programs/${program.slug}/` }, message: 'Expected a permanent program alias redirect' },
    { status: 301, headers: {}, message: 'Incorrect program alias redirect destination' },
    { status: 308, headers: { Location: `${SITE_URL}/programs/` }, message: 'Incorrect program alias redirect destination' },
  ];
  for (const item of cases) {
    const result = await checkSeoDeployment(builtSite(pathname => pathname === alias ? item : {}));
    assert.equal(result.aliasesChecked, result.expectedAliases - 1);
    assert.deepEqual(result.failures, [`${alias}: ${item.message}`]);
  }
});

test('public deployment check accepts permanent redirect of the former Arabic contact URL', async () => {
  const legacyPath = legacyPageAliases[0].path;
  const result = await checkSeoDeployment(builtSite(pathname => pathname === legacyPath
    ? { status: 301, headers: { Location: '/contact/', 'X-Robots-Tag': 'noindex' } }
    : {}));
  assert.equal(result.aliasesChecked, result.expectedAliases);
  assert.deepEqual(result.failures, []);
});

test('public deployment check rejects noindex on legacy aliases in HTML and hosting headers', async () => {
  const legacyPath = legacyPageAliases[0].path;
  const programAlias = buildPrograms.length ? `/programs/${buildPrograms[0].id}/` : undefined;
  const result = await checkSeoDeployment(builtSite((pathname, html) => {
    if (pathname === programAlias) return { body: html.replace(/(<meta[^>]*name="robots"[^>]*content=")[^"]+/, '$1noindex, follow') };
    if (pathname === legacyPath) return { headers: { 'X-Robots-Tag': 'noindex' } };
    return {};
  }));
  assert.equal(result.aliasesChecked, result.expectedAliases - (programAlias ? 2 : 1));
  assert.deepEqual(result.failures, [
    ...(programAlias ? [`${programAlias}: Alias forbids indexing`] : []),
    `${legacyPath}: The hosting X-Robots-Tag forbids indexing`,
  ]);
});

test('public deployment check catches soft 404s on genuinely missing pages', async () => {
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/kcy2/' ? { status: 200 } : {}));
  assert.equal(result.missingPagesChecked, 1);
  assert.deepEqual(result.failures, ['/kcy2/: Expected HTTP 404, received 200']);
});

test('public deployment check rejects missing pages that redirect through HTML or JavaScript', async () => {
  const result = await checkSeoDeployment(builtSite((pathname, html) => {
    if (pathname === '/kcy2/') return { body: html.replace('</head>', '<meta http-equiv="refresh" content="0;url=/"></head>') };
    if (pathname === '/seo-check-missing-page/') return { body: html.replace('</body>', '<script>window.location.replace("/")</script></body>') };
    return {};
  }));
  assert.equal(result.missingPagesChecked, 0);
  assert.deepEqual(result.failures, [
    '/kcy2/: Missing page must not redirect with a meta refresh',
    '/seo-check-missing-page/: Missing page must not redirect with an inline script',
  ]);
});

test('public deployment check catches a historical URL redirecting to the wrong page', async () => {
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/about'
    ? { headers: { Location: SITE_URL + '/' } }
    : {}));
  assert.equal(result.redirectsChecked, 1);
  assert.deepEqual(result.failures, ['/about: Incorrect redirect destination']);
});

test('public deployment check loads the deployed program snapshot first without credentials', async () => {
  const requests: { pathname: string; init?: RequestInit }[] = [];
  const serve = builtSite();
  const result = await checkSeoDeployment(async (input, init) => {
    requests.push({ pathname: new URL(String(input)).pathname, init });
    return serve(input, init);
  });
  assert.equal(requests[0].pathname, '/programs-snapshot.json');
  assert.ok(requests.some(request => request.pathname === '/api/public/chairman-message'));
  assert.ok(requests.every(request => request.init?.credentials === 'omit'));
  assert.deepEqual(result.failures, []);
});

test('public deployment check rejects invalid current chairman data without retaining an older statement', async () => {
  for (const body of ['{', JSON.stringify({ message: { ...chairmanDocument.message, status: 'draft' } }),
    JSON.stringify({ message: { ...chairmanDocument.message, photo_url: 'https://untrusted.example/photo.jpg' } })]) {
    setPublishedChairman(publishedChairman);
    const result = await checkSeoDeployment(builtSite(pathname => pathname === '/api/public/chairman-message' ? { body } : {}));
    assert.ok(result.failures.includes('/api/public/chairman-message: Invalid published chairman document'));
    assert.equal(activeChairman.value, null);
    assert.equal(result.pagesChecked, result.expectedPages - 2);
    for (const pathname of ['/about/chairman-message/', '/en/about/chairman-message/']) {
      assert.ok(result.failures.includes(`${pathname}: Missing, stale, or duplicate page title`));
    }
  }
});

test('public deployment check clears old chairman metadata when the published feed is unavailable', async () => {
  const serve = builtSite();
  for (const networkFailure of [false, true]) {
    setPublishedChairman(publishedChairman);
    const result = await checkSeoDeployment(async (input, init) => {
      if (new URL(String(input)).pathname === '/api/public/chairman-message') {
        if (networkFailure) throw new TypeError('Chairman feed is offline');
        return new Response('Unavailable', { status: 503 });
      }
      return serve(input, init);
    });
    assert.ok(result.failures.includes(`/api/public/chairman-message: ${networkFailure ? 'Chairman feed is offline' : 'HTTP 503'}`));
    assert.equal(activeChairman.value, null);
    assert.equal(result.pagesChecked, result.expectedPages - 2);
  }
});

test('a genuinely unpublished chairman feed cannot validate old indexable statement pages', async () => {
  setPublishedChairman(publishedChairman);
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/api/public/chairman-message'
    ? { body: JSON.stringify({ message: null }) } : {}));
  assert.equal(activeChairman.value, null);
  assert.equal(result.pagesChecked, result.expectedPages - 2);
  assert.deepEqual([...result.failures].sort(), [
    '/about/chairman-message/: Missing, stale, or duplicate page title',
    '/en/about/chairman-message/: Missing, stale, or duplicate page title',
  ]);
});

test('current published chairman content still exposes stale deployed page metadata', async () => {
  setPublishedChairman(publishedChairman);
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/api/public/chairman-message'
    ? { body: JSON.stringify({ message: { ...chairmanDocument.message, message_ar: 'كلمة جديدة منشورة لرئيس مجلس إدارة إذاعة الريان.' } }) } : {}));
  assert.equal(result.pagesChecked, result.expectedPages - 1);
  assert.deepEqual(result.failures, ['/about/chairman-message/: Missing, stale, or duplicate description']);
});

test('public deployment check rejects an invalid snapshot and clears any previous program registry', async () => {
  setPublishedPrograms(buildPrograms);
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/programs-snapshot.json'
    ? { body: JSON.stringify({ programs: [{ id: 'unvalidated' }], page: {} }) }
    : {}));
  assert.ok(result.failures.includes('/programs-snapshot.json: Invalid published program snapshot'));
  assert.equal(result.expectedPages, 20 + careersSnapshot.opportunities.length * 2 + buildStaff.length * 2);
  assert.equal(result.expectedAliases, legacyPageAliases.length + staffAliasCount);
});

test('public deployment check reports a missing snapshot instead of falling back to initialized programs', async () => {
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/programs-snapshot.json'
    ? { status: 404, body: 'Not found' }
    : {}));
  assert.ok(result.failures.includes('/programs-snapshot.json: HTTP 404'));
  assert.equal(result.expectedAliases, legacyPageAliases.length + staffAliasCount);
});

test('public deployment check rejects a null snapshot instead of accepting a failed CMS read as an empty directory', async () => {
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/programs-snapshot.json'
    ? { body: 'null' }
    : {}));
  assert.ok(result.failures.includes('/programs-snapshot.json: Invalid published program snapshot'));
  assert.equal(result.expectedPages, 20 + careersSnapshot.opportunities.length * 2 + buildStaff.length * 2);
  assert.equal(result.expectedAliases, legacyPageAliases.length + staffAliasCount);
});

test('public deployment check accepts a valid empty CMS document and empty program sitemap', async () => {
  const emptyDocument = {
    programs: [],
    page: { title: 'البرامج', titleEn: 'Programs', description: '', descriptionEn: '', note: '', noteEn: '', revision: 1 },
  };
  const result = await checkSeoDeployment(builtSite((pathname, html) => {
    if (pathname === '/programs-snapshot.json') return { body: JSON.stringify(emptyDocument) };
    if (pathname === '/programs-sitemap.xml') return { body: '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>' };
    if (pathname === '/sitemap.xml') return { body: changeXml(html, document => {
      for (const entry of [...document.querySelectorAll('url')]) {
        if (/\/programs\/[^/]+\/$/.test(entry.querySelector('loc')?.textContent || '')) entry.remove();
      }
    }) };
    return {};
  }));
  assert.equal(result.expectedPages, 20 + careersSnapshot.opportunities.length * 2 + buildStaff.length * 2);
  assert.equal(result.expectedAliases, legacyPageAliases.length + staffAliasCount);
  assert.deepEqual(result.failures, []);
});

test('public deployment check requires the live program sitemap in robots.txt', async () => {
  const result = await checkSeoDeployment(builtSite((pathname, html) => pathname === '/robots.txt'
    ? { body: html.replace(/^Sitemap:\s*https:\/\/rayanfm\.net\/programs-sitemap\.xml\s*$/gim, '') }
    : {}));
  assert.deepEqual(result.failures, ['/robots.txt: Live program sitemap is not advertised']);
});

test('public deployment check requires a readable program sitemap', async () => {
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/programs-sitemap.xml'
    ? { status: 404 }
    : {}));
  assert.deepEqual(result.failures, ['/programs-sitemap.xml: HTTP 404']);
});

test('public deployment check rejects missing, duplicate, or unpublished program sitemap URLs', { skip: !buildPrograms.length }, async () => {
  const changes = [
    (document: Document) => document.querySelector('url')!.remove(),
    (document: Document) => document.documentElement.append(document.querySelector('url')!.cloneNode(true)),
    (document: Document) => { document.querySelector('loc')!.textContent = `${SITE_URL}/programs/unpublished/`; },
  ];
  for (const change of changes) {
    const result = await checkSeoDeployment(builtSite((pathname, html) => pathname === '/programs-sitemap.xml'
      ? { body: changeXml(html, change) }
      : {}));
    assert.deepEqual(result.failures, ['/programs-sitemap.xml: Program sitemap must contain exactly the published localized program URLs']);
  }
});

test('public deployment check rejects program sitemap artwork or language alternates that do not match the CMS', { skip: !buildPrograms.length }, async () => {
  const cases = [
    { namespace: 'http://www.google.com/schemas/sitemap-image/1.1', tag: 'loc', message: 'Program sitemap has missing or incorrect artwork' },
    { namespace: 'http://www.w3.org/1999/xhtml', tag: 'link', message: 'Program sitemap has missing or incorrect language alternates' },
  ];
  for (const item of cases) {
    const result = await checkSeoDeployment(builtSite((pathname, html) => pathname === '/programs-sitemap.xml'
      ? { body: changeXml(html, document => document.getElementsByTagNameNS(item.namespace, item.tag)[0].remove()) }
      : {}));
    assert.deepEqual(result.failures, [`/programs-sitemap.xml: ${item.message}`]);
  }
});

test('public deployment check only accepts program sitemap lastmod values from saved nonfuture CMS updates', { skip: !buildPrograms.length }, async () => {
  const namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9';
  const savedUpdate = '2025-01-02T03:04:05.000Z';
  for (const value of [savedUpdate, '2000-01-01T00:00:00.000Z', 'Thu, 02 Jan 2025 03:04:05 GMT', undefined]) {
    const result = await checkSeoDeployment(builtSite((pathname, html) => {
      if (pathname === '/programs-snapshot.json') {
        const document = JSON.parse(html);
        document.programs[0].updatedAt = savedUpdate;
        return { body: JSON.stringify(document) };
      }
      if (pathname === '/programs-sitemap.xml') return { body: changeXml(html, document => {
        for (const entry of [...document.getElementsByTagNameNS(namespace, 'url')]) {
          if (!entry.getElementsByTagNameNS(namespace, 'loc')[0].textContent?.endsWith(`/programs/${buildPrograms[0].slug}/`)) continue;
          for (const old of [...entry.getElementsByTagNameNS(namespace, 'lastmod')]) old.remove();
          if (value) {
            const lastmod = document.createElementNS(namespace, 'lastmod');
            lastmod.textContent = value;
            entry.append(lastmod);
          }
        }
      }) };
      return {};
    }));
    assert.deepEqual(result.failures, value === savedUpdate ? [] : ['/programs-sitemap.xml: Program sitemap lastmod must match the saved program update time']);
  }
});

test('public deployment check rejects fabricated lastmod values when the CMS has no saved program update', { skip: !buildPrograms.length }, async () => {
  for (const savedUpdate of [undefined, '2999-01-01T00:00:00.000Z']) {
    const result = await checkSeoDeployment(builtSite((pathname, html) => {
      if (pathname === '/programs-snapshot.json') {
        const document = JSON.parse(html);
        document.programs[0].updatedAt = savedUpdate;
        return { body: JSON.stringify(document) };
      }
      if (pathname === '/programs-sitemap.xml') return { body: changeXml(html, document => {
        const entry = document.querySelector('url')!;
        entry.querySelector('lastmod')?.remove();
        const lastmod = document.createElementNS('http://www.sitemaps.org/schemas/sitemap/0.9', 'lastmod');
        lastmod.textContent = savedUpdate || '2025-01-02T03:04:05.000Z';
        entry.append(lastmod);
      }) };
      return {};
    }));
    assert.deepEqual(result.failures, ['/programs-sitemap.xml: Program sitemap lastmod must match the saved program update time']);
  }
});


test('public deployment check requires the current validated staff snapshot and clears old staff metadata', async () => {
  setPublishedStaff(buildStaff);
  for (const body of ['null', '{"members":[]}']) {
    const result = await checkSeoDeployment(builtSite(pathname => pathname === '/staff-snapshot.json' ? { body } : {}));
    assert.ok(result.failures.includes('/staff-snapshot.json: Invalid published staff document'));
    assert.equal(result.expectedPages, 20 + buildPrograms.length * 2 + careersSnapshot.opportunities.length * 2);
  }
  const missing = await checkSeoDeployment(builtSite(pathname => pathname === '/staff-snapshot.json' ? { status: 503 } : {}));
  assert.ok(missing.failures.includes('/staff-snapshot.json: HTTP 503'));
});

test('public deployment check permits an actually empty staff directory without restoring old profiles', async () => {
  const empty = { ...staffSnapshot, members: [], departments: [], metadata: { ...staffSnapshot.metadata, totalMembers: 0, departments: 0 } };
  const result = await checkSeoDeployment(builtSite((pathname, html) => {
    if (pathname === '/staff-snapshot.json') return { body: JSON.stringify(empty) };
    if (pathname === '/team/sitemap.xml') return { body: changeXml(html, document => {
      for (const entry of [...document.querySelectorAll('url')]) if (/\/team\/[^/]+\/$/.test(entry.querySelector('loc')?.textContent || '')) entry.remove();
    }) };
    if (pathname === '/team/' || pathname === '/en/team/') {
      const dom = new JSDOM(html);
      const document = dom.window.document;
      for (const card of [...document.querySelectorAll('[data-member-id]')]) card.remove();
      const script = document.querySelector('script[type="application/ld+json"]')!;
      const data = JSON.parse(script.textContent!);
      const list = data['@graph'].find((entity: Record<string, unknown>) => String(entity['@id']).endsWith('#team-directory'));
      list.numberOfItems = 0; list.itemListElement = [];
      script.textContent = JSON.stringify(data).replace(/</g, '\\u003c');
      const body = dom.serialize(); dom.window.close(); return { body };
    }
    if (pathname === '/sitemap.xml') return { body: changeXml(html, document => {
      for (const entry of [...document.querySelectorAll('url')]) if (/\/team\/[^/]+\/$/.test(entry.querySelector('loc')?.textContent || '')) entry.remove();
    }) };
    return {};
  }));
  assert.equal(result.expectedPages, 20 + buildPrograms.length * 2 + careersSnapshot.opportunities.length * 2);
  assert.deepEqual(result.failures, []);
});

test('public deployment check rejects a staff profile whose structured identity differs from the published person', { skip: !buildStaff.length }, async () => {
  const pathname = staffProfilePath(buildStaff[0], 'en');
  const result = await checkSeoDeployment(builtSite((path, html) => {
    if (path !== pathname) return {};
    const dom = new JSDOM(html);
    const script = dom.window.document.querySelector('script[type="application/ld+json"]')!;
    const data = JSON.parse(script.textContent!);
    data['@graph'].find((item: Record<string, unknown>) => item['@type'] === 'ProfilePage').mainEntity = { '@id': 'https://wrong.example/person' };
    script.textContent = JSON.stringify(data).replace(/</g, '\\u003c');
    const body = dom.serialize(); dom.window.close(); return { body };
  }));
  assert.deepEqual(result.failures, [`${pathname}: ProfilePage must identify the published employee`]);
});

test('public deployment check rejects staff sitemap alternates which do not identify both profile languages', { skip: !buildStaff.length }, async () => {
  const result = await checkSeoDeployment(builtSite((pathname, html) => pathname === '/sitemap.xml' ? { body: changeXml(html, document => {
    const entry = [...document.querySelectorAll('url')].find(item => item.querySelector('loc')?.textContent === `${SITE_URL}${staffProfilePath(buildStaff[0])}`)!;
    entry.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')[0].remove();
  }) } : {}));
  assert.deepEqual(result.failures, ['/sitemap.xml: Staff sitemap profile has incorrect language alternates']);
});


test('public deployment check accepts permanent old staff-ID and name-alias redirects to the current name URL', { skip: !buildStaff.length }, async () => {
  const aliases = new Map(buildStaff.flatMap(member => ['ar', 'en'].flatMap(locale => staffProfileAliasPaths(member, locale).map(alias => [alias, staffProfilePath(member, locale)]))));
  for (const status of [301, 308]) {
    const result = await checkSeoDeployment(builtSite(pathname => aliases.has(pathname)
      ? { status, body: '', headers: { Location: aliases.get(pathname)! } } : {}));
    assert.equal(result.aliasesChecked, result.expectedAliases);
    assert.deepEqual(result.failures, []);
  }
});


test('public deployment check accepts the discoverable team sitemap with a noindex XML header', async () => {
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/team/sitemap.xml'
    ? { headers: { 'X-Robots-Tag': 'noindex, follow' } } : {}));
  assert.deepEqual(result.failures, []);
});

test('public deployment check rejects staff IDs or duplicate URLs in the canonical team sitemap', { skip: !buildStaff.length }, async () => {
  for (const duplicate of [false, true]) {
    const result = await checkSeoDeployment(builtSite((pathname, html) => pathname === '/team/sitemap.xml' ? { body: changeXml(html, document => {
      if (duplicate) document.documentElement.append(document.querySelector('url')!.cloneNode(true));
      else [...document.querySelectorAll('loc')].find(location => /\/team\/[^/]+\/$/.test(location.textContent || ''))!.textContent = SITE_URL + staffProfilePath(buildStaff[0].id);
    }) } : {}));
    assert.deepEqual(result.failures, ['/team/sitemap.xml: Team sitemap must contain exactly the published canonical name URLs']);
  }
});


test('public deployment check detects a missing published employee link on the Team directory', { skip: !buildStaff.length }, async () => {
  const result = await checkSeoDeployment(builtSite((pathname, html) => {
    if (pathname !== '/en/team/') return {};
    const dom = new JSDOM(html);
    const path = staffProfilePath(buildStaff[0], 'en');
    for (const link of [...dom.window.document.querySelectorAll('main a')]) if (link.getAttribute('href') === path) link.remove();
    const body = dom.serialize(); dom.window.close(); return { body };
  }));
  assert.deepEqual(result.failures, ['/en/team/: Team directory must link every active canonical profile before JavaScript']);
});

test('public deployment check permits a sparse employee alias when the actual name remains readable', { skip: !buildStaff.length }, async () => {
  const member = buildStaff[0], alias = staffProfileAliasPaths(member, 'en')[0];
  const result = await checkSeoDeployment(builtSite((pathname, html) => pathname === alias ? { body: html.replace(/<main(?:\s[^>]*)?>[\s\S]*?<\/main>/, `<main><h1>${member.nameEn}</h1></main>`) } : {}));
  assert.deepEqual(result.failures, []);
});
