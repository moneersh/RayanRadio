import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { SITE_URL, pageSeo, indexablePaths, activePrograms, localizedPath } from '../../src/seo/site';

for (const locale of ['ar', 'en'] as const) {
  for (const route of indexablePaths) {
    test(`${locale}: ${route} ships readable content and unique crawlable metadata`, () => {
      const expected = pageSeo(route, locale);
      const filename = path.join('dist', localizedPath(route, locale), 'index.html');
      assert.ok(existsSync(filename));
      const html = readFileSync(filename, 'utf8');
      const document = new JSDOM(html).window.document;
      assert.equal(document.documentElement.lang, locale);
      assert.equal(document.querySelectorAll('title').length, 1);
      assert.equal(document.title, expected.title);
      assert.equal(document.querySelectorAll('meta[name="description"]').length, 1);
      assert.equal(document.querySelector('meta[name="description"]')?.getAttribute('content'), expected.description);
      assert.equal(document.querySelectorAll('link[rel="canonical"]').length, 1);
      assert.equal(document.querySelector('link[rel="canonical"]')?.getAttribute('href'), expected.url);
      assert.equal(document.querySelectorAll('h1').length, 1);
      assert.ok((document.querySelector('main')?.textContent || '').length > 100);
      assert.ok(!html.includes('/src/assets/'));
      for (const alternate of expected.alternates) assert.equal(document.querySelector(`link[hreflang="${alternate.hreflang}"]`)?.getAttribute('href'), alternate.href);
      const schema = JSON.parse(document.querySelector('script[type="application/ld+json"]')!.textContent!);
      assert.ok(schema['@graph'].some((item: Record<string, unknown>) => item['@type'] === 'RadioStation'));
      assert.ok(!html.includes('+963-16-222222'));
      const stylesheets = [...document.querySelectorAll('link[rel="stylesheet"][href^="/assets/"]')];
      assert.ok(stylesheets.length >= 2);
      // Styles used by prerendered markup must load even when JS is unavailable.
      const css = stylesheets.map(link => {
        assert.ok(!link.hasAttribute('data-seo-prerender'), 'CSS must survive the client handoff');
        const asset = path.join('dist', link.getAttribute('href')!);
        return readFileSync(asset, 'utf8');
      }).join('');
      for (const id of new Set(html.match(/data-v-[a-f0-9]+/g))) assert.ok(css.includes(id), `Missing production CSS for ${id}`);
      const program = activePrograms.find(item => route === `/programs/${item.id}`);
      if (program) {
        assert.equal(document.querySelector('h1')?.textContent?.trim(), locale === 'en' ? program.titleEn : program.title);
        assert.ok(schema['@graph'].some((item: Record<string, unknown>) => item['@type'] === 'RadioSeries'));
      }
    });
  }
}

test('sitemap covers all canonical pages and excludes errors and query duplicates', () => {
  const document = new JSDOM(readFileSync('dist/sitemap.xml', 'utf8'), { contentType: 'application/xml' }).window.document;
  const locations = [...document.querySelectorAll('loc')].map(item => item.textContent);
  assert.equal(locations.length, indexablePaths.length * 2);
  assert.equal(new Set(locations).size, locations.length);
  for (const route of indexablePaths) for (const locale of ['ar', 'en']) assert.ok(locations.includes(SITE_URL + localizedPath(route, locale)));
  assert.ok(locations.every(item => !item!.includes('?') && !item!.includes('404')));
});

test('canonical normalization and error indexing are explicit', () => {
  assert.equal(pageSeo('/en/programs/1/?utm_source=test#top', 'en').url, `${SITE_URL}/en/programs/1/`);
  assert.equal(pageSeo('/programs/missing', 'ar').noindex, true);
  assert.equal(pageSeo('/missing', 'en').noindex, true);
});

test('search bots share public access restrictions and have a sitemap', () => {
  const robots = readFileSync('public/robots.txt', 'utf8');
  assert.ok(robots.includes('User-agent: *\nAllow: /'));
  assert.ok(robots.includes('Disallow: /api/'));
  assert.ok(robots.includes(`Sitemap: ${SITE_URL}/sitemap.xml`));
  assert.ok(!robots.includes('Crawl-delay'));
});
