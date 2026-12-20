import programsPage from '../../deployment/cms/seed/programs-page.json';
import programSeed from '../../deployment/cms/seed/programs.json';
import { setPublishedChairman, setPublishedPrograms } from '../../src/seo/site';
setPublishedPrograms(programSeed);
import { describe, expect, it, vi } from 'vitest';
import { transformVNodeArgs } from 'vue';
import { pageSeo, SITE_URL, SOCIAL_CHANNELS, LISTENING_PLATFORMS, LIVE_STREAM_URL, activePrograms, programPath, resolveProgram, localizedPath, indexablePaths, legacyPageAliases } from '../../src/seo/site';
import { seoMetaTags, serializeSchema } from '../../src/seo/head';
import { fetchPrerenderContent, latestContentDate, requirePublishedPrograms, requirePublishedCareers } from '../../src/seo/prerender-content';
import careersDocument from '../fixtures/careers.json';
import seed from '../../deployment/cms/seed/staff.json';
import { render } from '../../src/entry-prerender';

describe('shared search and social output', () => {
  it('canonicalizes known legacy page aliases and their encoded browser pathnames', () => {
    for (const alias of legacyPageAliases) {
      for (const path of [alias.path, encodeURI(alias.path)]) {
        for (const locale of ['ar', 'en'] as const) {
          expect(pageSeo(path, locale)).toEqual(pageSeo(alias.target, locale));
          expect(localizedPath(`${path}#section`, locale)).toBe(`${localizedPath(alias.target, locale)}#section`);
        }
      }
      expect(indexablePaths).not.toContain(alias.path);
    }
  });

  it('uses descriptive program URLs while preserving numeric links and their page metadata', () => {
    expect(new Set(activePrograms.map(program => program.slug)).size).toBe(activePrograms.length);
    for (const program of activePrograms) {
      expect(program.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(resolveProgram(program.id)).toBe(program);
      expect(resolveProgram(program.slug)).toBe(program);
      expect(indexablePaths).toContain(programPath(program));
      expect(indexablePaths).not.toContain(`/programs/${program.id}`);
      for (const locale of ['ar', 'en'] as const) {
        const descriptive = pageSeo(programPath(program), locale);
        expect(pageSeo(`/programs/${program.id}`, locale)).toEqual(descriptive);
        expect(descriptive.noindex).toBe(false);
        expect(localizedPath(`/programs/${program.id}#schedule`, locale)).toBe(`${locale === 'en' ? '/en' : ''}${programPath(program)}/#schedule`);
      }
    }
    expect(resolveProgram('missing')).toBeUndefined();
  });

  it('keeps editorial sharing copy independent of the search snippet', () => {
    const page = {
      ...pageSeo('/', 'en'),
      title: 'Search title',
      description: 'A concise search summary.',
      ogTitle: 'A title written for sharing',
      ogDescription: 'An introduction for a shared link.',
    };
    const tags = seoMetaTags(page, 'en');
    expect(tags.find(tag => tag.name === 'description')?.content).toBe(page.description);
    expect(tags.find(tag => tag.property === 'og:title')?.content).toBe(page.ogTitle);
    expect(tags.find(tag => tag.property === 'og:description')?.content).toBe(page.ogDescription);
    expect(tags.find(tag => tag.name === 'twitter:title')?.content).toBe(page.ogTitle);
    expect(tags.find(tag => tag.name === 'twitter:description')?.content).toBe(page.ogDescription);
  });

  it('serializes literal markup safely without changing structured-data text', () => {
    const graph = [{
      '@type': 'WebPage',
      name: 'Arabic العربية < English',
      description: '</script><script>alert("example")</script> & literal < text',
    }];
    const serialized = serializeSchema(graph);
    expect(serialized).not.toContain('<');
    expect(serialized).not.toContain('</script>');
    const parsed = JSON.parse(serialized);
    expect(parsed['@context']).toBe('https://schema.org');
    expect(parsed['@graph']).toEqual(graph);
  });

  it.each(['ar', 'en'] as const)('connects the station to its official profiles, listening channels, and editorial principles in %s', locale => {
    const seo = pageSeo('/contact', locale);
    const graph = JSON.parse(serializeSchema(seo.graph))['@graph'];
    const station = graph.find((item: Record<string, unknown>) => item['@type'] === 'RadioStation');
    const broadcast = graph.find((item: Record<string, unknown>) => item['@type'] === 'BroadcastService');
    const audio = graph.find((item: Record<string, unknown>) => item['@type'] === 'AudioObject');
    for (const channel of [...SOCIAL_CHANNELS, ...LISTENING_PLATFORMS]) expect(station.sameAs).toContain(channel.url);
    expect(station.publishingPrinciples).toBe(`${SITE_URL}/${locale === 'en' ? 'en/' : ''}about/#editorial`);
    expect(station.contactPoint).toMatchObject({ email: 'inquiries@rayanfm.net', availableLanguage: ['ar', 'en'] });
    for (const platform of LISTENING_PLATFORMS) expect(broadcast.availableChannel).toContainEqual(expect.objectContaining({ serviceUrl: platform.url }));
    expect(audio.contentUrl).toBe(LIVE_STREAM_URL);
  });

  it('describes visible About sections and the radio directory without inventing YouTube videos', () => {
    const about = pageSeo('/about', 'en').graph.find(item => item['@type'] === 'AboutPage');
    expect(about?.hasPart).toEqual(expect.arrayContaining([
      expect.objectContaining({ '@id': `${SITE_URL}/en/about/#editorial`, text: expect.stringContaining('Accuracy') }),
      expect.objectContaining({ '@id': `${SITE_URL}/en/about/#goals` }),
    ]));
    const catalog = pageSeo('/programs', 'en').graph;
    const directory = catalog.find(item => item['@type'] === 'ItemList');
    expect(directory?.itemListElement).toHaveLength(activePrograms.length);
    expect(catalog.some(item => item['@type'] === 'VideoObject')).toBe(false);
    for (const locale of ['ar', 'en'] as const) {
      expect(pageSeo('/', locale).graph.some(item => item['@type'] === 'ItemList')).toBe(false);
    }
  });
});

describe('published content for search-engine HTML', () => {
  const chairman = {
    status: 'published', name_ar: 'رئيس الإذاعة', name_en: 'Station Chairman',
    message_ar: 'رسالة منشورة للمستمعين.', message_en: 'Our published statement to listeners.',
    photo_url: 'https://admin.rayanfm.net/media/chairman.webp',
    published_at: '2026-11-20T10:00:00Z', first_published_at: '2026-11-20T10:00:00Z',
    last_published_at: '2026-11-21T10:00:00Z', created_at: null, version: 2,
    updated_at: '2026-11-21T10:00:00Z',
  };
  it('builds article metadata and structured data for the dedicated chairman page', () => {
    setPublishedChairman(chairman);
    try {
      const seo = pageSeo('/about/chairman-message', 'en');
      expect(seo.ogType).toBe('article');
      expect(seo.publishedTime).toBe(chairman.first_published_at);
      expect(seo.modifiedTime).toBe(chairman.last_published_at);
      expect(seo.image).toBe(chairman.photo_url);
      expect(seo.graph.some(item => item['@type'] === 'Article')).toBe(true);
      expect(seo.title).toContain(chairman.name_en);
      expect(seo.description).toContain(chairman.name_en);
      expect(seo.graph.find(item => item['@type'] === 'Person')).toMatchObject({ name: chairman.name_en, alternateName: chairman.name_ar, image: { url: chairman.photo_url } });
      expect(seo.imageWidth).toBeUndefined();
      expect(seoMetaTags(seo, 'en').some(tag => tag.property === 'article:published_time')).toBe(true);
    } finally {
      setPublishedChairman(null);
    }
  });
  it('links the known bilingual founder to the station without labeling every chairman a founder', () => {
    try {
      setPublishedChairman({ ...chairman, name_en: 'Tarek Abu Saleh', name_ar: 'طارق أبو صالح' });
      for (const locale of ['ar', 'en'] as const) {
        const seo = pageSeo('/about/chairman-message', locale);
        const person = seo.graph.find(item => item['@type'] === 'Person');
        expect(seo.graph.find(item => item['@type'] === 'RadioStation')?.founder).toEqual({ '@id': person?.['@id'] });
      }
      setPublishedChairman(chairman);
      expect(pageSeo('/about/chairman-message', 'en').graph.find(item => item['@type'] === 'RadioStation')?.founder).toBeUndefined();
    } finally {
      setPublishedChairman(null);
    }
  });
  it('loads published staff into Team and the published statement into About without credentials', async () => {
    const staff = structuredClone(seed);
    staff.members[0].nameEn = 'Freshly Published Presenter';
    const request = vi.fn(async (url: RequestInfo | URL, _options?: RequestInit) => new Response(JSON.stringify(
      String(url).endsWith('/api/staff') ? staff : String(url).endsWith('/api/station-programs') ? { programs: programSeed, page: { ...programsPage, revision: 1 } } : String(url).endsWith('/api/careers') ? careersDocument : { message: chairman },
    ), { status: 200 }));
    const content = await fetchPrerenderContent('https://admin.rayanfm.net', request);
    expect(content.warnings).toEqual([]);
    expect(request).toHaveBeenCalledTimes(4);
    expect(request.mock.calls.every(([, options]) => options?.credentials === 'omit' && !('Authorization' in (options.headers || {})))).toBe(true);
    expect(request.mock.calls.every(([, options]) => options?.redirect === 'manual'
      && options.headers && new Headers(options.headers).get('User-Agent') === 'RayanFM-Prerender/1.0')).toBe(true);
    // Vue Test Utils leaves its global VNode stub transformer installed after
    // mounting. This direct SSR render must use the real page components.
    transformVNodeArgs();
    const html = await render('/en/about/', 'en', content);
    expect(html).not.toContain('Freshly Published Presenter');
    expect(html).toContain('/en/team/');
    const team = await render('/en/team/', 'en', content);
    expect(team).toContain('Freshly Published Presenter');
    expect(html).toContain(chairman.message_en);
    expect(html).toContain('Station Chairman');
  });

  it('keeps unavailable staff and unpublished statements out of the public snapshot', async () => {
    const request = vi.fn(async (url: RequestInfo | URL) => String(url).endsWith('/api/staff')
      ? new Response('{}', { status: 503 })
      : new Response(JSON.stringify({ message: { ...chairman, status: 'draft' } }), { status: 200 }));
    const content = await fetchPrerenderContent('https://admin.rayanfm.net', request);
    expect(content.staff).toBeUndefined();
    expect(content.chairman).toBeUndefined();
    expect(content.warnings).toHaveLength(4);
  });

  const programDocument = { programs: programSeed, page: { ...programsPage, revision: 1 } };
  const publicDocument = (url: RequestInfo | URL) => String(url).endsWith('/api/staff') ? seed
    : String(url).endsWith('/api/station-programs') ? programDocument : String(url).endsWith('/api/careers') ? careersDocument : { message: chairman };
  const publicResponse = (url: RequestInfo | URL) => new Response(JSON.stringify(publicDocument(url)), {
    headers: { 'Content-Type': 'application/json' },
  });

  it.each(['ar', 'en'] as const)('prerenders the homepage-to-program directory discovery path in %s', async locale => {
    const content = await fetchPrerenderContent('https://rayanfm.net', async url => publicResponse(url));
    transformVNodeArgs();
    const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
    const home = parse(await render(localizedPath('/', locale), locale, content));
    const directoryPath = localizedPath('/programs', locale);
    for (const selector of ['main .home-hero a', 'main .page-navigation a']) {
      expect([...home.querySelectorAll(selector)].some(link => link.getAttribute('href') === directoryPath)).toBe(true);
    }
    const directory = parse(await render(directoryPath, locale, content));
    const links = [...directory.querySelectorAll('main #station-programs a[href]')];
    const programs = requirePublishedPrograms(content).programs;
    expect(programs.length).toBeGreaterThan(0);
    for (const program of programs) {
      const link = links.find(anchor => anchor.getAttribute('href') === localizedPath(programPath(program), locale));
      expect(link?.textContent).toContain(locale === 'en' ? program.titleEn || program.title : program.title);
    }
  });

  it.each(['network', 'timeout', 429, 503] as const)('retries one transient program-feed failure (%s) and retains validated public content', async failure => {
    const signals: AbortSignal[] = [];
    let attempts = 0;
    const request = vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
      if (String(url).endsWith('/api/station-programs')) {
        attempts++;
        signals.push(options!.signal as AbortSignal);
        if (attempts === 1) {
          if (typeof failure === 'number') return new Response('private upstream details', { status: failure });
          throw Object.assign(new Error('private upstream details'), { name: failure === 'timeout' ? 'TimeoutError' : 'TypeError' });
        }
      }
      return publicResponse(url);
    });
    const content = await fetchPrerenderContent('https://rayanfm.net', request);
    expect(attempts).toBe(2);
    expect(signals[0]).not.toBe(signals[1]);
    expect(signals.every(signal => signal instanceof AbortSignal)).toBe(true);
    expect(requirePublishedPrograms(content)).toEqual(programDocument);
    expect(content.staff).toMatchObject(seed);
    expect(content.chairman?.name_en).toBe(chairman.name_en);
    expect(content.warnings).toEqual([]);
  });

  it.each([
    { status: 401, body: 'private upstream details', reason: 'HTTP 401' },
    { status: 302, body: 'private upstream details', reason: 'redirect' },
    { status: 200, body: '<html>private upstream details</html>', reason: 'invalid_response' },
    { status: 200, body: JSON.stringify({ programs: [] }), reason: 'invalid_response' },
  ])('does not retry a rejected or invalid public document ($status, $reason)', async ({ status, body, reason }) => {
    let attempts = 0;
    const request = vi.fn(async (url: RequestInfo | URL) => {
      if (!String(url).endsWith('/api/station-programs')) return publicResponse(url);
      attempts++;
      return new Response(body, { status, headers: { Location: 'https://untrusted.example/private?secret=hidden' } });
    });
    const content = await fetchPrerenderContent('https://rayanfm.net', request);
    expect(attempts).toBe(1);
    expect(content.programs).toBeUndefined();
    expect(content.warnings).toEqual([`Published programs unavailable (${reason}); no program content will be prerendered.`]);
    expect(() => requirePublishedPrograms(content)).toThrow('static deployment is blocked');
    expect(JSON.stringify(content)).not.toMatch(/private|secret|untrusted/);
  });

  it.each(['network', 'timeout', 'HTTP 503'] as const)('bounds failed program reads to two attempts and reports only the safe reason (%s)', async reason => {
    let attempts = 0;
    const request = vi.fn(async (url: RequestInfo | URL) => {
      if (!String(url).endsWith('/api/station-programs')) return publicResponse(url);
      attempts++;
      if (reason === 'HTTP 503') return new Response('private upstream details', { status: 503 });
      throw Object.assign(new Error('https://provider.invalid/?secret=hidden'), { name: reason === 'timeout' ? 'TimeoutError' : 'TypeError' });
    });
    const content = await fetchPrerenderContent('https://rayanfm.net', request);
    expect(attempts).toBe(2);
    expect(content.warnings).toEqual([`Published programs unavailable (${reason}); no program content will be prerendered.`]);
    expect(() => requirePublishedPrograms(content)).toThrow('static deployment is blocked');
    expect(JSON.stringify(content)).not.toMatch(/private|provider|secret/);
  });

  it('accepts a validated empty published directory without restoring initialization content', async () => {
    const empty = { programs: [], page: { ...programsPage, revision: 1 } };
    const content = await fetchPrerenderContent('https://rayanfm.net', async url => String(url).endsWith('/api/station-programs')
      ? new Response(JSON.stringify(empty)) : publicResponse(url));
    expect(requirePublishedPrograms(content)).toEqual(empty);
    expect(content.warnings).toEqual([]);
  });

  it('uses only valid, non-future content dates and never manufactures freshness', () => {
    const now = Date.parse('2026-11-26T18:00:00Z');
    expect(latestContentDate([undefined, 'not-a-date', '2028-01-01'], now)).toBeUndefined();
    expect(latestContentDate(['2026-11-20', '2026-11-22T12:00:00-07:00'], now)).toBe('2026-11-22T19:00:00.000Z');
  });

  it('requires a validated careers feed for deployment and permits a truly empty directory', async () => {
    const content = await fetchPrerenderContent('https://rayanfm.net', async url => String(url).endsWith('/api/careers')
      ? new Response('{}', { status: 503 }) : publicResponse(url));
    expect(content.careers).toBeUndefined();
    expect(content.warnings).toEqual(['Published careers unavailable (HTTP 503); no opportunity content will be prerendered.']);
    expect(() => requirePublishedCareers(content)).toThrow('static deployment is blocked');
    const valid = await fetchPrerenderContent('https://rayanfm.net', async url => publicResponse(url));
    expect(requirePublishedCareers(valid)).toEqual(careersDocument);
  });
});
