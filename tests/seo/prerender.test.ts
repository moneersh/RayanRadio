import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { SITE_URL, pageSeo, indexablePaths, activePrograms, activeOpportunities, localizedPath, programPath, legacyPageAliases, setPublishedChairman, setPublishedPrograms, setPublishedOpportunities, setPublishedStaff, activeStaff, staffProfilePath, staffProfileAliasPaths } from '../../src/seo/site';
import { parseProgramsDocument, programImageUrl } from '../../src/features/programs/services/programsApi';
import { parseCareersDocument } from '../../src/features/careers/services/careersApi';
import { parseStaffData } from '../../src/features/staff/services/staffApi';
import { staffProfileMeta, staffProfileName } from '../../shared/staff-profile.mjs';
import { teamDirectoryMeta, teamDirectoryPath, TEAM_DIRECTORY_COPY } from '../../shared/team-directory.mjs';
import { latestContentDate } from '../../src/seo/prerender-content';
import { parseChairmanMessage } from '../../src/features/about/services/chairmanApi';
import type { Program } from '../../src/features/programs/types/programs';

// Metadata expectations must use the same published CMS document as the build.
// Failed feeds block deployment; historical initialization data is never used.
const snapshot: unknown = JSON.parse(readFileSync('dist/programs-snapshot.json', 'utf8'));
setPublishedPrograms(snapshot === null ? [] : parseProgramsDocument(snapshot).programs);
const careers = parseCareersDocument(JSON.parse(readFileSync('dist/careers-snapshot.json', 'utf8')));
setPublishedOpportunities(careers.opportunities);
const staff = parseStaffData(JSON.parse(readFileSync('dist/staff-snapshot.json', 'utf8')));
setPublishedStaff(staff.members);
const publishedChairman = parseChairmanMessage(JSON.parse(readFileSync('tmp/seo-chairman-snapshot.json', 'utf8')));
assert.ok(publishedChairman, 'The SEO release check requires a published chairman statement.');
setPublishedChairman(publishedChairman);
const programTitle = (program: Program, locale: string) => locale === 'en' ? program.titleEn || program.title : program.title;
const programDescription = (program: Program, locale: string) => locale === 'en' ? program.descriptionEn || program.description : program.description;

test('program metadata is derived from the validated published build snapshot', () => {
  assert.equal(activePrograms.length, snapshot === null ? 0 : parseProgramsDocument(snapshot).programs.length);
  assert.ok(activePrograms.every(program => program.isActive));
});

test('careers metadata is derived only from published CMS opportunities and excludes application forms', () => {
  assert.equal(activeOpportunities.length, careers.opportunities.length);
  for (const opportunity of activeOpportunities) {
    assert.ok(indexablePaths.includes(`/careers/${opportunity.slug}`));
    assert.equal(pageSeo(`/careers/${opportunity.slug}/apply`, 'ar').noindex, true);
  }
  assert.equal(pageSeo('/careers/success', 'en').noindex, true);
});

for (const locale of ['ar', 'en'] as const) {
  for (const route of indexablePaths) {
    test(`${locale}: ${route} ships readable content and unique crawlable metadata`, () => {
      const expected = pageSeo(route, locale);
      const filename = path.join('dist', localizedPath(route, locale), 'index.html');
      assert.ok(existsSync(filename));
      const html = readFileSync(filename, 'utf8');
      const document = new JSDOM(html).window.document;
      assert.equal(document.querySelector('link[rel="preload"][as="image"][href="/images/background/backgroundMic.webp"]'), null,
        'The background is discovered from rendered styles without an unused speculative preload');
      if (['/', '/live', '/about', '/programs', '/contact', '/privacy-policy', '/terms-of-service', '/careers'].includes(route)) {
        assert.doesNotMatch(document.querySelector('main')?.innerHTML || '', /background-image:url\(['"]?['"]?\)/);
      }
      assert.equal(document.documentElement.lang, locale);
      assert.equal(document.querySelectorAll('title').length, 1);
      assert.equal(document.title, expected.title);
      assert.equal(document.querySelectorAll('meta[name="description"]').length, 1);
      assert.equal(document.querySelector('meta[name="description"]')?.getAttribute('content'), expected.description);
      for (const [selector, content] of [
        ['meta[property="og:title"]', expected.ogTitle],
        ['meta[property="og:description"]', expected.ogDescription],
        ['meta[property="og:url"]', expected.url],
        ['meta[property="og:image"]', expected.image],
        ['meta[name="twitter:title"]', expected.ogTitle],
        ['meta[name="twitter:description"]', expected.ogDescription],
        ['meta[name="twitter:image"]', expected.image],
      ]) {
        assert.equal(document.querySelectorAll(selector).length, 1, `Duplicate or absent social metadata: ${selector}`);
        assert.equal(document.querySelector(selector)?.getAttribute('content'), content);
      }
      assert.equal(document.querySelectorAll('link[rel="canonical"]').length, 1);
      assert.equal(document.querySelector('link[rel="canonical"]')?.getAttribute('href'), expected.url);
      assert.equal(document.querySelectorAll('h1').length, 1);
      const member = activeStaff.find(member => route === staffProfilePath(member).replace(/\/$/, ''));
      const mainText = document.querySelector('main')?.textContent || '';
      assert.ok(member ? mainText.includes(staffProfileName(member, locale)) : mainText.length > 100);
      const headings = [...document.querySelectorAll('main h1, main h2, main h3, main h4, main h5, main h6')];
      assert.equal(headings[0]?.tagName, 'H1', 'The page heading must introduce the main content');
      for (let index = 1; index < headings.length; index++) {
        const previousLevel = Number(headings[index - 1].tagName.slice(1));
        const currentLevel = Number(headings[index].tagName.slice(1));
        assert.ok(currentLevel <= previousLevel + 1, `Heading level skipped before ${headings[index].textContent}`);
      }
      for (const image of document.querySelectorAll('img')) assert.ok(image.hasAttribute('alt'), `Image lacks alternative text: ${image.getAttribute('src')}`);
      assert.ok(!html.includes('/src/assets/'));
      for (const alternate of expected.alternates) assert.equal(document.querySelector(`link[hreflang="${alternate.hreflang}"]`)?.getAttribute('href'), alternate.href);
      const schema = JSON.parse(document.querySelector('script[type="application/ld+json"]')!.textContent!);
      const station = schema['@graph'].find((item: Record<string, unknown>) => item['@type'] === 'RadioStation');
      assert.ok(station);
      assert.equal(station.email, 'inquiries@rayanfm.net');
      if (route === '/about/chairman-message') {
        const article = schema['@graph'].find((item: Record<string, unknown>) => item['@type'] === 'Article');
        const person = schema['@graph'].find((item: Record<string, unknown>) => item['@id'] === article?.author?.['@id']);
        assert.equal(person?.['@type'], 'Person');
        assert.equal(person?.name, locale === 'ar' ? publishedChairman.name_ar : publishedChairman.name_en);
        assert.equal(person?.image?.url, publishedChairman.photo_url);
        assert.equal(document.querySelector('main .chairman-portrait')?.getAttribute('src'), publishedChairman.photo_url);
        assert.equal(document.querySelector('main .chairman-page-fallback'), null, 'A published statement must not render the unavailable message');
      }
      const broadcast = schema['@graph'].find((item: Record<string, unknown>) => item['@type'] === 'BroadcastService');
      assert.equal(broadcast.broadcastFrequency.broadcastFrequencyValue, 90.2);
      assert.ok(!html.includes('+963-16-222222'));
      const stylesheets = [...document.querySelectorAll('link[rel="stylesheet"][href^="/assets/"]')];
      assert.ok(stylesheets.length >= 2, 'Global and rendered component CSS must load before JavaScript');
      assert.equal(new Set(stylesheets.map(link => link.getAttribute('href'))).size, stylesheets.length, 'Shared component CSS must be linked only once');
      // Styles used by prerendered markup must load even when JS is unavailable.
      const css = stylesheets.map(link => {
        assert.ok(!link.hasAttribute('data-seo-prerender'), 'CSS must survive the client handoff');
        const asset = path.join('dist', link.getAttribute('href')!);
        return readFileSync(asset, 'utf8');
      }).join('');
      if (['/', '/live', '/about', '/programs', '/contact', '/privacy-policy', '/terms-of-service', '/careers'].includes(route)) {
        assert.ok(((document.querySelector('main')?.innerHTML || '') + css).includes('/images/background/backgroundMic.webp'),
          'The actual hero background remains available through rendered markup or linked CSS');
      }
      for (const id of new Set(html.match(/data-v-[a-f0-9]+/g))) assert.ok(css.includes(id), `Missing production CSS for ${id}`);
      for (const selector of ['.page-navigation', '.station-hero']) {
        if (document.querySelector(selector)) assert.ok(css.includes(selector), `Missing shared CSS for ${selector}`);
      }
      if (member) {
        assert.equal(document.querySelector('h1')?.textContent?.trim(), staffProfileName(member, locale));
        const expectedGraph = staffProfileMeta(member, locale).graph;
        for (const expectedEntity of expectedGraph) {
          const entity = schema['@graph'].find((item: Record<string, unknown>) => item['@id'] === expectedEntity['@id']);
          assert.ok(entity, 'ProfilePage and Person are present before JavaScript');
          for (const [key, value] of Object.entries(expectedEntity)) assert.deepEqual(entity[key], value);
        }
      }
      const program = activePrograms.find(item => route === programPath(item));
      if (program) {
        assert.equal(document.querySelector('h1')?.textContent?.trim(), programTitle(program, locale));
        const series = schema['@graph'].find((item: Record<string, unknown>) => item['@type'] === 'RadioSeries');
        const fullDescription = programDescription(program, locale);
        assert.equal(series?.description, fullDescription);
        assert.ok(document.querySelector('main')?.textContent?.includes(fullDescription), 'Editorial program description must remain readable');
        const searchDescription = locale === 'en' ? program.seoDescriptionEn : program.seoDescription;
        if (searchDescription) assert.equal(expected.description, searchDescription);
      }
    });
  }
}

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: every canonical page has a distinct title and search summary`, () => {
    const documents = indexablePaths.map(route => new JSDOM(readFileSync(path.join('dist', localizedPath(route, locale), 'index.html'), 'utf8')).window.document);
    const titles = documents.map(document => document.title);
    const descriptions = documents.map(document => document.querySelector('meta[name="description"]')?.getAttribute('content'));
    assert.ok(titles.every(title => title.trim().length > 0));
    assert.ok(descriptions.every(description => description && description.trim().length > 0));
    assert.equal(new Set(titles).size, titles.length);
    assert.equal(new Set(descriptions).size, descriptions.length);
  });

  test(`${locale}: the homepage includes the large crawlable news feature before client JavaScript runs`, () => {
    const document = new JSDOM(readFileSync(path.join('dist', localizedPath('/', locale), 'index.html'), 'utf8')).window.document;
    const feature = document.querySelector('main .home-news-feature');
    assert.ok(feature, 'News must be present in the generated homepage HTML');
    assert.ok(feature.querySelector('#home-news-title')?.textContent?.trim());
    const expected = locale === 'en' ? '/news/?lang=en' : '/news/';
    assert.equal(feature.querySelector('a.home-news-image-link')?.getAttribute('href'), expected);
    assert.equal(feature.querySelector('a.home-news-cta')?.getAttribute('href'), expected);
    const image = feature.querySelector('img.home-news-image');
    assert.equal(image?.getAttribute('src'), '/assets/images/Sunset-Studio-Scene.webp');
    assert.equal(image?.getAttribute('width'), '1670');
    assert.equal(image?.getAttribute('height'), '941');
    assert.equal(image?.getAttribute('alt'), '', 'The image is decorative within its named news link');
    assert.ok(feature.querySelector('a.home-news-image-link')?.getAttribute('aria-label')?.trim());
  });

  test(`${locale}: the homepage links to the localized program directory without JavaScript`, () => {
    const document = new JSDOM(readFileSync(path.join('dist', localizedPath('/', locale), 'index.html'), 'utf8')).window.document;
    const href = localizedPath('/programs', locale);
    for (const selector of ['main .home-hero a', 'main .page-navigation a']) {
      const link = [...document.querySelectorAll(selector)].find(anchor => anchor.getAttribute('href') === href);
      assert.ok(link, `No crawlable link to ${href} in ${selector}`);
      assert.ok(link.textContent?.trim(), `Missing descriptive anchor text for ${href}`);
    }
    assert.ok(!document.querySelector('iframe[src*="youtube"]'), 'Homepage navigation must not depend on a video player');
  });

  test(`${locale}: /programs exposes all station programs as crawlable links without JavaScript`, () => {
    const document = new JSDOM(readFileSync(path.join('dist', localizedPath('/programs', locale), 'index.html'), 'utf8')).window.document;
    const directory = document.querySelector('main #station-programs');
    assert.ok(directory, 'The program directory must be present in the generated HTML');
    const links = [...directory.querySelectorAll('a[href]')];
    for (const program of activePrograms) {
      const href = localizedPath(programPath(program), locale);
      const link = links.find(anchor => anchor.getAttribute('href') === href);
      assert.ok(link, `No crawlable link to ${href}`);
      assert.ok(link.textContent?.includes(programTitle(program, locale)), `Missing descriptive anchor text for ${href}`);
      if (program.image) assert.equal(link.querySelector('img')?.getAttribute('src'), programImageUrl(program.image), `Missing CMS artwork for ${href}`);
      if (programDescription(program, locale)) assert.equal(link.querySelector('.program-description')?.textContent?.trim(), programDescription(program, locale), `Missing CMS description for ${href}`);
    }
    assert.ok(!document.querySelector('iframe[src*="youtube"]'), 'Public program links must be available before a video player is loaded');
  });
}

test('sitemap covers all canonical pages and excludes errors and query duplicates', () => {
  const document = new JSDOM(readFileSync('dist/sitemap.xml', 'utf8'), { contentType: 'application/xml' }).window.document;
  const locations = [...document.querySelectorAll('loc')].map(item => item.textContent);
  assert.equal(locations.length, indexablePaths.length * 2 + 2);
  assert.equal(new Set(locations).size, locations.length);
  for (const route of indexablePaths) for (const locale of ['ar', 'en']) assert.ok(locations.includes(SITE_URL + localizedPath(route, locale)));
  for (const locale of ['ar', 'en'] as const) {
    const url = SITE_URL + localizedPath('/about/chairman-message', locale);
    const entry = [...document.querySelectorAll('url')].find(item => item.querySelector('loc')?.textContent === url);
    assert.equal(entry?.getElementsByTagNameNS('http://www.google.com/schemas/sitemap-image/1.1', 'loc')[0]?.textContent, publishedChairman.photo_url);
  }
  assert.ok(locations.includes(`${SITE_URL}/news/`), 'The main sitemap must discover the live CMS news archive');
  assert.ok(locations.includes(`${SITE_URL}/news/?lang=en`), 'The main sitemap must discover the English news archive');
  assert.ok(locations.every(item => (!item!.includes('?') || item === `${SITE_URL}/news/?lang=en`) && !item!.includes('404')));
  assert.ok(locations.every(item => !/\/programs\/\d+\//.test(item!)), 'Legacy numeric aliases must not be advertised as canonical pages');
});

test('canonical normalization and error indexing are explicit', () => {
  const program = activePrograms[0];
  if (program) assert.equal(pageSeo(`/en/programs/${program.id}/?utm_source=test#top`, 'en').url, SITE_URL + localizedPath(programPath(program), 'en'));
  assert.equal(pageSeo('/programs/missing', 'ar').noindex, true);
  assert.equal(pageSeo('/missing', 'en').noindex, true);
});

test('previously shared numeric URLs retain full content with their descriptive canonical', () => {
  for (const locale of ['ar', 'en'] as const) for (const program of activePrograms) {
    const alias = `${locale === 'en' ? '/en' : ''}/programs/${program.id}/`;
    const document = new JSDOM(readFileSync(path.join('dist', alias, 'index.html'), 'utf8')).window.document;
    assert.equal(document.querySelector('h1')?.textContent?.trim(), programTitle(program, locale));
    assert.ok(document.querySelector('main')?.textContent?.includes(programDescription(program, locale)));
    assert.equal(document.querySelector('link[rel="canonical"]')?.getAttribute('href'), SITE_URL + localizedPath(programPath(program), locale));
    assert.ok(!/\bnoindex\b/.test(document.querySelector('meta[name="robots"]')?.getAttribute('content') || ''), 'Canonical aliases remain crawlable and indexable');
  }
});

test('previously published page URLs ship full content with their current canonical', () => {
  const sitemap = new JSDOM(readFileSync('dist/sitemap.xml', 'utf8'), { contentType: 'application/xml' }).window.document;
  for (const alias of legacyPageAliases) {
    const expected = pageSeo(alias.target, alias.locale);
    const document = new JSDOM(readFileSync(path.join('dist', alias.path, 'index.html'), 'utf8')).window.document;
    const canonical = new JSDOM(readFileSync(path.join('dist', localizedPath(alias.target, alias.locale), 'index.html'), 'utf8')).window.document;
    assert.equal(document.documentElement.lang, alias.locale);
    assert.equal(document.querySelector('h1')?.textContent, canonical.querySelector('h1')?.textContent);
    assert.equal(document.querySelector('main')?.textContent, canonical.querySelector('main')?.textContent);
    if (alias.target === '/contact') {
      assert.ok(document.querySelector('#contact-form'), 'Legacy contact URL must include the actual contact form');
    }
    assert.equal(document.querySelector('link[rel="canonical"]')?.getAttribute('href'), expected.url);
    assert.ok(!/\bnoindex\b/.test(document.querySelector('meta[name="robots"]')?.getAttribute('content') || ''));
    assert.ok(![...sitemap.querySelectorAll('loc')].some(location => location.textContent === SITE_URL + alias.path));
  }
});

test('the optional AI-readable summary links to descriptive canonical program pages', () => {
  const summary = readFileSync('dist/llms.txt', 'utf8');
  assert.ok(summary.startsWith('# Rayan FM'));
  for (const member of activeStaff) assert.ok(summary.includes(SITE_URL + staffProfilePath(member, 'en')));
  for (const program of activePrograms) assert.ok(summary.includes(SITE_URL + localizedPath(programPath(program), 'en')));
  for (const line of summary.split('\n').filter(value => value.includes('/en/programs/'))) {
    assert.ok(!line.includes('- [ — '), 'Programs without an English title must use their published Arabic name');
    assert.ok(!/:\s*$/.test(line), 'Empty descriptions must not leave blank summary labels');
  }
  assert.ok(!/\/programs\/\d+\//.test(summary));
  assert.ok(summary.includes(`${SITE_URL}/news/`));
  assert.ok(summary.includes(`${SITE_URL}/news/sitemap.xml`));
});

test('search bots share public access restrictions and have a sitemap', () => {
  const robots = readFileSync('public/robots.txt', 'utf8');
  assert.ok(robots.includes('User-agent: *\nAllow: /'));
  assert.ok(robots.includes('Disallow: /api/'));
  assert.ok(robots.includes(`Sitemap: ${SITE_URL}/sitemap.xml`));
  assert.ok(robots.includes(`Sitemap: ${SITE_URL}/news/sitemap.xml`));
  assert.ok(robots.includes(`Sitemap: ${SITE_URL}/careers-sitemap.xml`));
  assert.ok(robots.includes(`Sitemap: ${SITE_URL}/content-updates.xml\n`));
  assert.ok(robots.includes(`Sitemap: ${SITE_URL}/content-updates.xml?lang=en`));
  assert.ok(!robots.includes('Crawl-delay'));
});

test('the fallback remains non-indexable and its noindex is accessible to crawlers', () => {
  const document = new JSDOM(readFileSync('dist/404.html', 'utf8')).window.document;
  const robots = readFileSync('public/robots.txt', 'utf8');
  assert.equal(document.querySelector('meta[name="robots"]')?.getAttribute('content'), 'noindex, follow');
  assert.ok(!/^Disallow:\s*\/404\.html\s*$/m.test(robots), 'Blocking the fallback would prevent crawlers reading its noindex');
  assert.ok(!document.querySelector('link[rel="canonical"][href="https://rayanfm.net/"]'), 'Do not turn the error fallback into an indexable home-page copy');
});


test('staff names are canonical while ID and previous-name pages preserve readable permanent destinations', () => {
  const sitemap = new JSDOM(readFileSync('dist/sitemap.xml', 'utf8'), { contentType: 'application/xml' }).window.document;
  const locations = [...sitemap.querySelectorAll('url > loc')].map(location => location.textContent);
  for (const member of activeStaff) for (const locale of ['ar', 'en'] as const) {
    const canonical = SITE_URL + staffProfilePath(member, locale);
    assert.ok(locations.includes(canonical));
    for (const alias of staffProfileAliasPaths(member, locale)) {
      const document = new JSDOM(readFileSync(path.join('dist', alias, 'index.html'), 'utf8')).window.document;
      assert.equal(document.querySelector('h1')?.textContent?.trim(), staffProfileName(member, locale));
      assert.equal(document.querySelector('link[rel="canonical"]')?.getAttribute('href'), canonical);
      assert.ok(!locations.includes(SITE_URL + alias));
    }
  }
});


test('the team sitemap contains only canonical bilingual names, saved portraits and actual modification times', () => {
  const document = new JSDOM(readFileSync('dist/team/sitemap.xml', 'utf8'), { contentType: 'application/xml' }).window.document;
  const entries = [...document.querySelectorAll('url')];
  const locations = entries.map(entry => entry.querySelector('loc')?.textContent);
  assert.equal(entries.length, activeStaff.length * 2 + 2);
  for (const member of activeStaff) for (const locale of ['ar', 'en'] as const) {
    const seo = staffProfileMeta(member, locale);
    assert.ok(locations.includes(seo.url));
    for (const alias of staffProfileAliasPaths(member, locale)) assert.ok(!locations.includes(SITE_URL + alias));
    const entry = entries[locations.indexOf(seo.url)];
    const modified = entry.querySelector('lastmod')?.textContent;
    const saved = member.updatedAt && Date.parse(member.updatedAt) <= Date.now() ? new Date(member.updatedAt).toISOString() : undefined;
    assert.equal(modified, saved);
  }
});


test('the dedicated Team directory is complete, canonical and discoverable in both languages before JavaScript', () => {
  const teamSitemap = new JSDOM(readFileSync('dist/team/sitemap.xml', 'utf8'), { contentType: 'application/xml' }).window.document;
  for (const locale of ['ar', 'en'] as const) {
    const meta = teamDirectoryMeta(activeStaff, locale);
    const document = new JSDOM(readFileSync(path.join('dist', teamDirectoryPath(locale), 'index.html'), 'utf8'), { url: meta.url }).window.document;
    assert.equal(document.querySelector('h1')?.textContent?.trim(), TEAM_DIRECTORY_COPY[locale].heading);
    assert.ok(document.querySelector('main')?.textContent?.includes(TEAM_DIRECTORY_COPY[locale].description));
    for (const member of activeStaff) assert.ok([...document.querySelectorAll('main a')].some(link => link.getAttribute('href') === staffProfilePath(member, locale)));
    const graph = JSON.parse(document.querySelector('script[type="application/ld+json"]')!.textContent!)['@graph'];
    for (const expected of meta.graph) {
      const entity = graph.find((item: Record<string, unknown>) => item['@id'] === expected['@id']);
      for (const [key, value] of Object.entries(expected)) assert.deepEqual(entity[key], value);
    }
    const entry = [...teamSitemap.querySelectorAll('url')].find(entry => entry.querySelector('loc')?.textContent === meta.url);
    assert.ok(entry, 'The directory belongs in the Team discovery sitemap');
    assert.equal(entry.querySelector('lastmod')?.textContent, latestContentDate([staff.metadata.lastUpdated, ...staff.members.map(member => member.updatedAt)]));
  }
});
