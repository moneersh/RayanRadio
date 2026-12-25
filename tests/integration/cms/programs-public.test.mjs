import { test } from 'node:test';
import { renderProgramsPublic } from '../../../server/cms/programs-public.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { JSDOM } from 'jsdom';
import { staffProfilePath } from '../../../shared/staff-profile.mjs';
import { teamDirectoryPath } from '../../../shared/team-directory.mjs';
import { CORE_INDEXABLE_PATHS } from '../../../shared/indexable-pages.mjs';
import { build } from 'esbuild';
import { build as buildBreakingNews } from 'esbuild';

const markdownModule = (await build({ entryPoints: ['shared/article-markdown.mjs'], bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], target: 'es2022', logLevel: 'silent' })).outputFiles[0].text;

const origin = 'https://rayanfm.net';
const admin = 'https://admin.rayanfm.net';
const shell = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title data-seo-prerender>Old directory title</title><meta name="description" content="Old description"><meta name="robots" content="noindex"><meta name="googlebot" content="noindex"><meta property="og:image" content="old.png"><meta name="twitter:title" content="Old tweet"><link rel="canonical" href="https://rayanfm.net/old/"><link rel="alternate" hreflang="en" href="https://rayanfm.net/old-en/"><script type="application/ld+json">{"old":true}</script><script id="tag-manager">window.tagManagerPreserved=true</script><link rel="stylesheet" href="/assets/Programs-current.css"><script type="module" src="/assets/index-current.js" crossorigin></script></head><body><div id="app"><div class="prerendered-site"><header id="site-header">Rayan FM header</header><main><section id="youtube-catalog">Original YouTube interface <button>Show videos</button><a href="https://www.youtube.com/@RayanFMRadio">YouTube channel</a></section><section id="station-programs"><h2>Old directory</h2><a href="/programs/stale/">Stale program</a></section></main><footer id="site-footer">Rayan FM footer</footer></div></div></body></html>`;
const page = { title: 'برامج الريان', titleEn: 'Our current programs', description: 'دليل برامجنا ومواعيدها', descriptionEn: 'Current shows and broadcast schedules', note: 'استمع مباشرة', noteEn: 'Listen live' };
const sample = { title: 'برنامج جديد', titleEn: 'A newly published program', slug: 'new-program', description: 'شرح البرنامج\nوتفاصيل من لوحة الإدارة', descriptionEn: 'A description saved in the CMS.', host: 'مقدم البرنامج', hostEn: 'Program presenter', schedule: 'كل أربعاء الساعة السادسة', scheduleEn: 'Wednesday at 6 PM', image: '/media/current-photo.webp', category: 'heritage', categoryLabel: 'تراث', categoryLabelEn: 'Heritage', duration: 'ساعة', durationEn: 'One hour', frequency: 'أسبوعياً', frequencyEn: 'Weekly', tags: ['ثقافة', 'تراث'], tagsEn: ['Culture', 'Heritage'], playlistId: 'PLabcdefghijklmnopqrstuvwx12345678', seoDescription: 'الوصف المخصص لمحركات البحث', seoDescriptionEn: 'A custom search description.', isActive: true, sortOrder: 0 };
const translations = Object.fromEntries(['ar', 'en'].map(locale => [locale, JSON.parse(readFileSync(new URL(`../../../src/i18n/${locale}.json`, import.meta.url), 'utf8'))]));

const breakingNewsModule = (await buildBreakingNews({ entryPoints: ['server/cms/breaking-news-public.mjs'], bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], target: 'es2022', logLevel: 'silent' })).outputFiles[0].text;

async function fixture(t) {
  const files = ['programs-public.mjs', 'programs.mjs', 'errors.mjs'].map(name => ({ type: 'ESModule', path: `/virtual/server/cms/${name}`, contents: readFileSync(new URL(`../../../server/cms/${name}`, import.meta.url), 'utf8') }));
  files.push({ type: 'ESModule', path: '/virtual/shared/content-discovery.mjs', contents: readFileSync(new URL('../../../shared/content-discovery.mjs', import.meta.url), 'utf8') });
  files.push({ type: 'ESModule', path: '/virtual/shared/news-discovery.mjs', contents: readFileSync(new URL('../../../shared/news-discovery.mjs', import.meta.url), 'utf8') });
  files.push({ type: 'ESModule', path: '/virtual/shared/article-markdown.mjs', contents: markdownModule });
  for (const name of ['staff-profile.mjs', 'staff-social-links.mjs', 'team-directory.mjs', 'indexable-pages.mjs']) files.push({ type: 'ESModule', path: '/virtual/shared/' + name, contents: readFileSync(new URL('../../../shared/' + name, import.meta.url), 'utf8') });
  files.push({ type: 'ESModule', path: '/virtual/server/cms/breaking-news-public.mjs', contents: breakingNewsModule });
  const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ compatibilityDate: '2026-11-20', modulesRoot: '/virtual', d1Databases: ['CMS_DB'], modules: [{ type: 'ESModule', path: '/virtual/entry.mjs', contents: `
    import { renderProgramsPublic } from './server/cms/programs-public.mjs';
    import { ProgramsStore, programInput, programsPageInput } from './server/cms/programs.mjs';
    let mode = '', observed = [], careers = [], careersModified = null, members = [], staffModified = '2026-01-10T12:00:00.000Z', modified = Date.parse('2026-01-01T12:00:00Z');
    const initialShell = ${JSON.stringify(shell)};
    export default { async fetch(request, env) {
      const url = new URL(request.url), store = new ProgramsStore(env.CMS_DB, { now: () => modified });
      if (url.pathname === '/__fixture') {
        const operation = await request.json();
        if (operation.mode !== undefined) mode = operation.mode;
        if (operation.modified !== undefined) modified = operation.modified;
        if (operation.careers !== undefined) careers = operation.careers;
        if (operation.careersModified !== undefined) careersModified = operation.careersModified;
        if (operation.members !== undefined) members = operation.members;
        if (operation.staffModified !== undefined) staffModified = operation.staffModified;
        let result = null;
        if (operation.create) result = await store.create(programInput(operation.create), 'test-editor');
        if (operation.update) result = await store.update(operation.update.id, programInput(operation.update.input, true), 'test-editor');
        if (operation.archive) await store.archive(operation.archive.id, operation.archive.revision, 'test-editor');
        if (operation.page) result = await store.savePage(programsPageInput(operation.page), 'test-editor');
        return Response.json({ result, observed });
      }
      const source = mode === 'storage-error' ? { data() { throw Error('D1 unavailable'); } } : store;
      return renderProgramsPublic(request, env, source, { hrStore: { async publicList() { return careers; }, async publicUpdatedAt() { if (mode === 'careers-error') throw Error('Careers metadata unavailable'); return careersModified; } }, contentStore: {
        async publicData() { if (mode === 'staff-error') throw Error('Staff unavailable'); return { members, metadata: { lastUpdated: staffModified } }; },
        async publicChairman() { if (mode === 'chairman-error') throw Error('Chairman unavailable'); return { updated_at: '2026-01-20T12:00:00.000Z', photo_url: 'https://rayanfm.net/media/chairman.webp' }; },
      }, fetcher: async incoming => {
        observed.push({ url: incoming.url, method: incoming.method, redirect: incoming.redirect, headers: [...incoming.headers] });
        if (mode === 'origin-error') throw Error('Origin unavailable');
        if (mode === 'origin-redirect') return new Response(null, { status: 301, headers: { Location: 'https://other.example/' } });
        if (mode === 'too-large') return new Response('x', { headers: { 'Content-Type': 'text/html', 'Content-Length': String(3*1024*1024) } });
        if (mode === 'body-stall') return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(initialShell)); } }), { headers: { 'Content-Type': 'text/html' } });
        const html = mode === 'hero-shell' ? initialShell.replace('<main>', '<main><section id="programs-hero"><h1>Our Programs</h1></section>') : initialShell;
        return new Response(mode === 'invalid-shell' ? '<html><head></head><body>Broken shell</body></html>' : html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex' } });
      } });
    } };` }, ...files] }] }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('CMS_DB');
  await db.exec('CREATE TABLE cms_programs (id TEXT PRIMARY KEY,slug TEXT NOT NULL,content_json TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,deleted INTEGER NOT NULL DEFAULT 0,sort_order INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL); CREATE TABLE cms_programs_page (id INTEGER PRIMARY KEY,content_json TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL);');
  await db.prepare('INSERT INTO cms_programs_page(id,content_json,updated_at,updated_by) VALUES(1,?,?,?)').bind(JSON.stringify(page), Date.parse('2026-01-01T12:00:00Z'), 'test-editor').run();
  const change = async operation => {
    const response = await mf.dispatchFetch(`${origin}/__fixture`, { method: 'POST', body: JSON.stringify(operation), headers: { 'Content-Type': 'application/json' } });
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  return { db, change, read: (path, options, host = origin) => mf.dispatchFetch(host + path, options) };
}

const documentOf = async response => new JSDOM(await response.text()).window.document;
const meta = (document, selector) => document.querySelector(selector)?.content;
const schema = document => JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'];

test('program Markdown renders full safe details while cards and search descriptions stay plain', async t => {
  const f = await fixture(t);
  const description = '## تفاصيل البرنامج\n\n**قصص** عن [المحطة](https://rayanfm.net/).\n\n<script>alert(1)</script>';
  const descriptionEn = '## Program stories\n\n**Heritage** from [the station](https://rayanfm.net/).\n\n<script>alert(1)</script>';
  await f.change({ create: { ...sample, description, descriptionEn, seoDescription: '', seoDescriptionEn: '' } });
  await f.change({ page: { ...page, description: '**مقدمة البرامج**', descriptionEn: '**Program introduction**', note: '[المحطة](https://rayanfm.net/)', noteEn: '[The station](https://rayanfm.net/)', revision: 1 } });
  for (const [prefix, heading, bold] of [['', 'تفاصيل البرنامج', 'قصص'], ['/en', 'Program stories', 'Heritage']]) {
    const detail = await documentOf(await f.read(`${prefix}/programs/new-program/`));
    assert.equal(detail.querySelector('.cms-program-panel .cms-markdown h3').textContent, heading);
    assert.equal(detail.querySelector('.cms-program-panel .cms-markdown strong').textContent, bold);
    assert.equal(detail.querySelector('.cms-program-panel .cms-markdown a').href, origin + '/');
    assert.equal(detail.querySelectorAll('h1').length, 1);
    assert.equal(detail.querySelectorAll('.cms-program-panel script').length, 0);
    assert.doesNotMatch(meta(detail, 'meta[name="description"]'), /##|\*\*|\]\(/);
    assert.doesNotMatch(schema(detail).find(item => item['@type'] === 'RadioSeries').description, /##|\*\*|\]\(/);
    const directory = await documentOf(await f.read(`${prefix}/programs/`));
    assert.equal(directory.querySelectorAll('.cms-program-card a').length, 1, 'A linked card cannot contain links from its summary');
    assert.doesNotMatch(directory.querySelector('.cms-program-description').textContent, /##|\*\*|\]\(/);
    assert.ok(directory.querySelector('.cms-program-intro strong'));
    assert.ok(directory.querySelector('.cms-program-note a'));
  }
});

test('the rendered directory respects the page hero heading and retains the current CMS title and cards', async t => {
  const f = await fixture(t);
  await f.change({ create: sample, mode: 'hero-shell' });
  const directory = await documentOf(await f.read('/en/programs/'));
  assert.equal(directory.querySelectorAll('main h1').length, 1);
  assert.equal(directory.querySelector('#programs-hero h1').textContent, 'Our Programs');
  assert.equal(directory.querySelector('#station-programs h2').textContent, page.titleEn);
  assert.equal(directory.querySelector('.cms-program-card h3').textContent, sample.titleEn);
});

test('edge search metadata stays aligned with the Vue route metadata in both languages', async t => {
  const f = await fixture(t);
  await f.change({ create: sample });
  for (const locale of ['ar', 'en']) {
    const prefix = locale === 'en' ? '/en' : '', messages = translations[locale];
    const directory = await documentOf(await f.read(`${prefix}/programs/`));
    assert.equal(directory.title, messages.pages.programs.metaTitle);
    assert.equal(meta(directory, 'meta[name="description"]'), messages.pages.programs.metaDescription);
    assert.equal(meta(directory, 'meta[property="og:title"]'), messages.pages.programs.ogTitle);
    assert.equal(meta(directory, 'meta[property="og:description"]'), messages.pages.programs.ogDescription);
    const detail = await documentOf(await f.read(`${prefix}/programs/new-program/`));
    assert.equal(detail.title, `${locale === 'en' ? sample.titleEn : sample.title} | ${messages.seo.siteName} FM 90.2`);
    assert.equal(meta(detail, 'meta[name="description"]'), locale === 'en' ? sample.seoDescriptionEn : sample.seoDescription);
    for (const document of [directory, detail]) {
      const station = schema(document).find(node => node['@type'] === 'RadioStation');
      for (const channel of ['https://www.linkedin.com/company/rayanfm/posts/', 'https://t.me/RayanFM902']) assert.ok(station.sameAs.includes(channel));
    }
  }
});

test('a newly saved CMS program has readable complete HTML and SEO immediately without a static page or rebuild', async t => {
  const f = await fixture(t);
  assert.equal((await f.read('/programs/new-program/')).status, 404);
  const { result: created } = await f.change({ create: sample });
  const response = await f.read('/programs/new-program/?utm_source=campaign', { headers: { Cookie: 'private=secret', Authorization: 'Bearer secret' } });
  assert.equal(response.status, 200);
  assert.doesNotMatch(response.headers.get('X-Robots-Tag'), /noindex/);
  const document = await documentOf(response);
  assert.equal(document.querySelector('h1').textContent, sample.title);
  assert.equal(document.querySelector('link[type="application/rss+xml"]').href, `${origin}/content-updates.xml`);
  assert.match(document.querySelector('main').textContent, /مقدم البرنامج/);
  assert.match(document.querySelector('main').textContent, /كل أربعاء الساعة السادسة/);
  assert.match(document.querySelector('main').textContent, /تفاصيل من لوحة الإدارة/);
  assert.equal(document.querySelector('main img').src, `${origin}/media/current-photo.webp`);
  assert.equal(document.querySelector('main img').alt, sample.title);
  assert.equal(document.querySelector('main img').getAttribute('fetchpriority'), 'high');
  assert.equal(document.querySelector('link[rel="preload"][as="image"]').href, document.querySelector('main img').src);
  const initial = JSON.parse(document.querySelector('#rayan-initial-programs').textContent);
  assert.equal(initial.programs[0].slug, 'new-program');
  assert.equal(initial.programs[0].title, sample.title);
  assert.equal(initial.page.titleEn, page.titleEn);
  assert.equal(document.querySelector('main a[href*="youtube.com/playlist"]').href, `https://www.youtube.com/playlist?list=${sample.playlistId}`);
  assert.equal(document.querySelector('link[rel="canonical"]').href, `${origin}/programs/new-program/`);
  assert.equal(document.querySelectorAll('title').length, 1);
  assert.equal(document.querySelectorAll('meta[name="description"]').length, 1);
  assert.equal(meta(document, 'meta[name="description"]'), sample.seoDescription);
  assert.equal(meta(document, 'meta[property="og:image"]'), `${origin}/media/current-photo.webp`);
  assert.equal(meta(document, 'meta[name="twitter:image"]'), `${origin}/media/current-photo.webp`);
  assert.equal(document.querySelectorAll('meta[name="googlebot"]').length, 0);
  assert.equal(document.querySelectorAll('script[type="application/ld+json"]').length, 1);
  const series = schema(document).find(value => value['@type'] === 'RadioSeries');
  assert.equal(series.name, sample.title); assert.equal(series.actor.name, sample.host);
  assert.equal(series.dateModified, created.updatedAt);
  assert.equal(document.querySelector('link[hreflang="en"]').href, `${origin}/en/programs/new-program/`);
  for (const selector of ['title', 'meta[name="description"]', 'link[rel="canonical"]', 'script[type="application/ld+json"]']) assert.ok(document.querySelector(selector).hasAttribute('data-seo-prerender'));
  assert.ok(document.querySelector('script[src="/assets/index-current.js"]'));
  assert.ok(document.querySelector('link[href="/assets/Programs-current.css"]'));
  assert.match(document.querySelector('#tag-manager').textContent, /tagManagerPreserved/);
  assert.ok(document.querySelector('#site-header')); assert.ok(document.querySelector('#site-footer'));
  const { observed } = await f.change({});
  assert.deepEqual(observed, [{ url: `${origin}/programs/`, method: 'GET', redirect: 'manual', headers: [['accept', 'text/html']] }]);
});

test('directory cards and live sitemaps reflect publishing, edits, renames and archives immediately', async t => {
  const f = await fixture(t);
  const { result: first } = await f.change({ create: sample });
  const directory = await documentOf(await f.read('/en/programs/'));
  assert.equal(directory.querySelector('#youtube-catalog'), null, 'The station directory does not display the channel-wide YouTube catalog');
  assert.equal(directory.querySelector('#station-programs h1').textContent, page.titleEn);
  assert.equal(directory.querySelector('.cms-program-card h2').textContent, sample.titleEn);
  assert.equal(directory.querySelector('.cms-program-card img').src, `${origin}/media/current-photo.webp`);
  assert.equal(directory.querySelector('.cms-program-card a').href, '/en/programs/new-program/');
  assert.doesNotMatch(directory.querySelector('#station-programs').textContent, /Stale program/);
  assert.equal(schema(directory).find(entry => entry['@type'] === 'ItemList').numberOfItems, 1);
  const checkSitemap = async (path, count) => {
    const response = await f.read(path); assert.equal(response.status, 200);
    assert.match(response.headers.get('Content-Type'), /application\/xml/);
    const document = new JSDOM(await response.text(), { contentType: 'application/xml' }).window.document;
    assert.equal(document.querySelectorAll('parsererror').length, 0);
    assert.equal(document.querySelectorAll('url').length, count);
    const entry = [...document.querySelectorAll('url')].find(url => url.querySelector('loc').textContent === `${origin}/programs/new-program/`);
    assert.equal(entry.querySelector('lastmod').textContent, first.updatedAt);
    assert.ok(entry.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link').length === 3);
    assert.equal(entry.getElementsByTagNameNS('http://www.google.com/schemas/sitemap-image/1.1', 'loc')[0].textContent, `${origin}/media/current-photo.webp`);
  };
  await checkSitemap('/programs-sitemap.xml', 2);
  await checkSitemap('/sitemap.xml', CORE_INDEXABLE_PATHS.length * 2 + 4);
  const mainMap = new JSDOM(await (await f.read('/sitemap.xml')).text(), { contentType: 'application/xml' }).window.document;
  for (const path of ['/about/chairman-message/', '/en/about/chairman-message/']) {
    const entry = [...mainMap.querySelectorAll('url')].find(item => item.querySelector('loc')?.textContent === origin + path);
    assert.equal(entry.getElementsByTagNameNS('http://www.google.com/schemas/sitemap-image/1.1', 'loc')[0].textContent, origin + '/media/chairman.webp');
  }
  const locations = [...mainMap.querySelectorAll('url > loc')].map(value => value.textContent);
  assert.equal(new Set(locations).size, locations.length);
  for (const route of CORE_INDEXABLE_PATHS) {
    const ar = route === '/' ? '/' : route + '/';
    const en = '/en' + ar;
    for (const path of [ar, en]) {
      const entry = [...mainMap.querySelectorAll('url')].find(value => value.querySelector('loc').textContent === origin + path);
      assert.ok(entry, `Missing canonical core page: ${path}`);
      const alternates = [...entry.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')];
      assert.deepEqual(Object.fromEntries(alternates.map(link => [link.getAttribute('hreflang'), link.getAttribute('href')])), { ar: origin + ar, en: origin + en, 'x-default': origin + ar });
    }
  }
  for (const path of ['/', '/en/', '/live/', '/en/live/']) {
    const entry = [...mainMap.querySelectorAll('url')].find(value => value.querySelector('loc').textContent === origin + path);
    assert.equal(entry.querySelector('lastmod'), null);
  }
  for (const [path, modified] of [['/programs/', first.updatedAt], ['/en/programs/', first.updatedAt], ['/about/', '2026-01-20T12:00:00.000Z'], ['/en/about/', '2026-01-20T12:00:00.000Z'],
    ['/about/chairman-message/', '2026-01-20T12:00:00.000Z'], ['/en/about/chairman-message/', '2026-01-20T12:00:00.000Z']]) {
    const entry = [...mainMap.querySelectorAll('url')].find(value => value.querySelector('loc').textContent === origin + path);
    assert.equal(entry.querySelector('lastmod').textContent, modified);
  }
  const updatedInput = { ...sample, slug: 'renamed-program', title: 'اسم معدل', image: '/media/updated-photo.webp', revision: first.revision };
  const { result: updated } = await f.change({ update: { id: first.id, input: updatedInput }, modified: Date.parse('2026-02-01T12:00:00Z') });
  assert.equal((await f.read('/programs/new-program/')).status, 404);
  const detail = await documentOf(await f.read('/programs/renamed-program/'));
  assert.equal(detail.querySelector('h1').textContent, updatedInput.title);
  assert.equal(meta(detail, 'meta[property="og:image"]'), `${origin}/media/updated-photo.webp`);
  assert.equal(schema(detail).find(entry => entry['@type'] === 'RadioSeries').dateModified, updated.updatedAt);
  const currentMap = await (await f.read('/programs-sitemap.xml')).text();
  assert.match(currentMap, /renamed-program/); assert.doesNotMatch(currentMap, /new-program/);
  await f.change({ archive: { id: updated.id, revision: updated.revision }, modified: Date.parse('2026-03-01T12:00:00Z') });
  const archived = await f.read('/programs/renamed-program/');
  assert.equal(archived.status, 404); assert.match(archived.headers.get('X-Robots-Tag'), /noindex/);
  assert.doesNotMatch(await (await f.read('/programs-sitemap.xml')).text(), /renamed-program/);
  const after = await documentOf(await f.read('/programs/'));
  assert.equal(after.querySelectorAll('.cms-program-card').length, 0);
});

test('main sitemap shares stable Careers freshness and pairs the Arabic and English News archives', async t => {
  const f = await fixture(t);
  const opportunity = { slug: 'current-position', updated_at: '2026-02-01T12:00:00.000Z' };
  const readSitemap = async () => {
    const response = await f.read('/sitemap.xml');
    assert.equal(response.status, 200);
    return new JSDOM(await response.text(), { contentType: 'application/xml' }).window.document;
  };
  await f.change({ careers: [opportunity], careersModified: opportunity.updated_at });
  let document = await readSitemap();
  const entry = (path, source = document) => [...source.querySelectorAll('url')].find(value => value.querySelector('loc').textContent === origin + path);
  for (const path of ['/careers/', '/en/careers/']) assert.equal(entry(path).querySelector('lastmod').textContent, opportunity.updated_at);
  for (const path of ['/careers/current-position/', '/en/careers/current-position/']) assert.equal(entry(path).querySelector('lastmod').textContent, opportunity.updated_at);
  const expectedAlternates = { ar: `${origin}/news/`, en: `${origin}/news/?lang=en`, 'x-default': `${origin}/news/` };
  for (const path of ['/news/', '/news/?lang=en']) {
    const links = [...entry(path).getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')];
    assert.deepEqual(Object.fromEntries(links.map(link => [link.getAttribute('hreflang'), link.getAttribute('href')])), expectedAlternates);
  }
  const removedAt = '2026-02-02T12:00:00.000Z';
  await f.change({ careers: [], careersModified: removedAt });
  document = await readSitemap();
  for (const path of ['/careers/', '/en/careers/']) assert.equal(entry(path).querySelector('lastmod').textContent, removedAt);
  assert.equal(entry('/careers/current-position/'), undefined);
  assert.equal(entry('/en/careers/current-position/'), undefined);
  const again = await readSitemap();
  assert.equal(entry('/careers/', again).querySelector('lastmod').textContent, removedAt);
  await f.change({ mode: 'careers-error' });
  const unavailable = await f.read('/sitemap.xml');
  assert.equal(unavailable.status, 503);
  assert.match(unavailable.headers.get('X-Robots-Tag'), /noindex/);
});

test('main sitemap adds only active bilingual employee profiles with their actual saved timestamps and removes archives immediately', async t => {
  const f = await fixture(t), firstAt = '2026-02-01T12:00:00.000Z', changedAt = '2026-02-02T12:00:00.000Z';
  const member = { id: 'Presenter_A-9', nameAr: 'مقدم الإذاعة', nameEn: 'Radio presenter', image: `${origin}/media/presenter.webp`, updatedAt: firstAt };
  await f.change({ members: [member, { ...member, id: 'private-inactive', active: false }, { ...member, id: 'private-deleted', deleted: true }], staffModified: firstAt });
  const readMap = async () => new JSDOM(await (await f.read('/sitemap.xml')).text(), { contentType: 'application/xml' }).window.document;
  let document = await readMap();
  for (const path of [staffProfilePath(member), staffProfilePath(member, 'en')]) {
    const entry = [...document.querySelectorAll('url')].find(value => value.querySelector('loc').textContent === origin + path);
    assert.ok(entry); assert.equal(entry.querySelector('lastmod').textContent, firstAt);
    assert.equal(entry.getElementsByTagNameNS('http://www.google.com/schemas/sitemap-image/1.1', 'loc')[0].textContent, member.image);
    assert.deepEqual(Object.fromEntries([...entry.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')].map(link => [link.getAttribute('hreflang'), link.getAttribute('href')])), {
      ar: origin + staffProfilePath(member), en: origin + staffProfilePath(member, 'en'), 'x-default': origin + staffProfilePath(member),
    });
  }
  assert.doesNotMatch(document.documentElement.outerHTML, /private-inactive|private-deleted/);
  assert.doesNotMatch(document.documentElement.outerHTML, /\/team\/Presenter_A-9\//);
  assert.doesNotMatch(await (await f.read('/programs-sitemap.xml')).text(), /\/team\//);
  await f.change({ members: [{ ...member, nameEn: 'Renamed employee', updatedAt: changedAt }], staffModified: changedAt });
  document = await readMap();
  assert.ok([...document.querySelectorAll('url')].find(value => value.querySelector('loc').textContent === origin + staffProfilePath({ ...member, nameEn: 'Renamed employee' })).textContent.includes(changedAt));
  assert.ok(![...document.querySelectorAll('loc')].some(value => value.textContent === origin + staffProfilePath(member)), 'A former name URL is never a second canonical sitemap entry');
  await f.change({ members: [], staffModified: changedAt }); document = await readMap();
  assert.doesNotMatch(document.documentElement.outerHTML, /\/team\/(?:radio_presenter|renamed_employee)\//);
  for (const path of ['/about/', '/en/about/']) assert.equal([...document.querySelectorAll('url')].find(value => value.querySelector('loc').textContent === origin + path).querySelector('lastmod').textContent, '2026-01-20T12:00:00.000Z');
  for (const locale of ['ar', 'en']) assert.equal([...document.querySelectorAll('url')].find(value => value.querySelector('loc').textContent === origin + teamDirectoryPath(locale)).querySelector('lastmod').textContent, changedAt);
});

test('main sitemap keeps bilingual Team directories with reciprocal links and real roster freshness even when empty', async t => {
  const f = await fixture(t), savedAt = '2026-02-01T12:00:00.000Z', memberAt = '2026-02-02T12:00:00.000Z';
  const member = { id: 'Presenter_A-9', nameEn: 'Radio presenter', updatedAt: memberAt };
  const read = async () => new JSDOM(await (await f.read('/sitemap.xml')).text(), { contentType: 'application/xml' }).window.document;
  const entry = (document, locale) => [...document.querySelectorAll('url')].find(value => value.querySelector('loc').textContent === origin + teamDirectoryPath(locale));
  await f.change({ members: [member, { ...member, id: 'hidden', active: false, updatedAt: '2026-02-03T12:00:00.000Z' }], staffModified: savedAt });
  const document = await read();
  for (const locale of ['ar', 'en']) {
    const directory = entry(document, locale);
    assert.ok(directory); assert.equal(directory.querySelector('lastmod').textContent, memberAt);
    assert.deepEqual(Object.fromEntries([...directory.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')].map(link => [link.getAttribute('hreflang'), link.getAttribute('href')])), {
      ar: origin + teamDirectoryPath('ar'), en: origin + teamDirectoryPath('en'), 'x-default': origin + teamDirectoryPath('ar'),
    });
  }
  await f.change({ members: [], staffModified: savedAt });
  const empty = await read();
  for (const locale of ['ar', 'en']) assert.equal(entry(empty, locale).querySelector('lastmod').textContent, savedAt);
  assert.equal(empty.documentElement.outerHTML, (await read()).documentElement.outerHTML);
  await f.change({ staffModified: '2099-01-01T12:00:00.000Z' });
  for (const locale of ['ar', 'en']) assert.equal(entry(await read(), locale).querySelector('lastmod'), null);
  assert.doesNotMatch(await (await f.read('/programs-sitemap.xml')).text(), /\/team\//);
});

test('canonical aliases, locale metadata, HEAD, noindex JSON, inactive pages and invalid methods are correct', async t => {
  const f = await fixture(t);
  const { result: created } = await f.change({ create: sample });
  // Old numeric IDs remain supported as aliases; the same path logic also covers UUID IDs.
  await f.db.prepare('UPDATE cms_programs SET id=? WHERE id=?').bind('42', created.id).run();
  for (const [path, target, host] of [
    ['/programs', '/programs/'], ['/en/programs', '/en/programs/'],
    ['/programs?lang=en', '/en/programs/'], ['/programs?lang=ar', '/programs/'],
    ['/programs/?lang=en', '/en/programs/'], ['/en/programs/?lang=ar', '/programs/'],
    ['/programs/42/?lang=en&utm_source=old', '/en/programs/new-program/?utm_source=old'],
    ['/en/programs/new-program/?lang=en', '/en/programs/new-program/'],
    ['/programs/42/?utm_source=old', '/programs/new-program/?utm_source=old'],
    ['/en/programs/42', '/en/programs/new-program/'], ['/programs/new-program', '/programs/new-program/'],
    ['/en/programs/new-program/', '/en/programs/new-program/', 'https://www.rayanfm.net'],
  ]) {
    const response = await f.read(path, { redirect: 'manual' }, host);
    assert.equal(response.status, 301, path); assert.equal(response.headers.get('Location'), origin + target);
  }
  const english = await documentOf(await f.read('/en/programs/new-program/'));
  assert.equal(english.documentElement.lang, 'en'); assert.equal(english.documentElement.dir, 'ltr');
  assert.equal(english.querySelector('link[type="application/rss+xml"]').href, `${origin}/content-updates.xml?lang=en`);
  assert.equal(english.querySelector('h1').textContent, sample.titleEn);
  assert.equal(meta(english, 'meta[name="description"]'), sample.seoDescriptionEn);
  assert.equal(schema(english).find(entry => entry['@type'] === 'RadioSeries').inLanguage, 'ar');
  for (const path of ['/programs/', '/programs/new-program/', '/sitemap.xml', '/programs-sitemap.xml', '/programs-snapshot.json']) {
    const response = await f.read(path, { method: 'HEAD' }); assert.equal(response.status, 200, path); assert.equal(await response.text(), '');
  }
  const snapshot = await f.read('/programs-snapshot.json');
  assert.match(snapshot.headers.get('X-Robots-Tag'), /noindex/);
  assert.equal((await snapshot.json()).programs[0].slug, sample.slug);
  for (const [path, options, host, status] of [
    ['/programs/', { method: 'POST' }, origin, 405], ['/programs/missing/', {}, origin, 404],
    ['/programs/new-program/extra/', {}, origin, 404], ['/programs/', {}, admin, 404],
  ]) {
    const response = await f.read(path, options, host); assert.equal(response.status, status, path); assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
  }
  await f.db.prepare('UPDATE cms_programs SET active=0 WHERE id=?').bind('42').run();
  const hidden = await f.read('/programs/new-program/'); assert.equal(hidden.status, 404); assert.match(hidden.headers.get('X-Robots-Tag'), /noindex/);
  assert.doesNotMatch(await (await f.read('/sitemap.xml')).text(), /new-program/);
});

test('escaped CMS text cannot inject markup or break structured data', async t => {
  const f = await fixture(t);
  const attack = { ...sample, title: 'برنامج </script><script id="injected">alert(1)</script>', description: '<img src=x onerror="alert(1)"> & تفاصيل', host: '<b>المقدم</b>', schedule: '"><iframe src="https://evil.example/"></iframe>', tags: ['<script>evil</script>'] };
  await f.change({ create: attack });
  for (const path of ['/programs/new-program/', '/programs/']) {
    const response = await f.read(path); assert.equal(response.status, 200);
    const document = await documentOf(response);
    assert.equal(document.querySelectorAll('#injected, iframe, img[onerror], b').length, 0);
    assert.match(document.querySelector('main').textContent, /<script id="injected">/);
    assert.doesNotThrow(() => schema(document));
    assert.equal(meta(document, 'meta[property="og:image:alt"]'), path === '/programs/' ? 'شعار إذاعة الريّان 90.2' : attack.title);
  }
});

test('source and origin failures return retryable noindex 503 rather than empty or stale indexable pages', async t => {
  const f = await fixture(t);
  await f.change({ create: sample });
  for (const mode of ['storage-error', 'origin-error', 'origin-redirect', 'too-large', 'invalid-shell', 'staff-error', 'chairman-error']) {
    await f.change({ mode });
    const paths = mode === 'storage-error' ? ['/programs/', '/programs/new-program/', '/sitemap.xml', '/programs-sitemap.xml', '/programs-snapshot.json'] : ['staff-error', 'chairman-error'].includes(mode) ? ['/sitemap.xml'] : ['/programs/', '/programs/new-program/'];
    for (const path of paths) {
      const response = await f.read(path);
      assert.equal(response.status, 503, `${mode}: ${path}`);
      assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
      assert.equal(response.headers.get('Retry-After'), '60');
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
      assert.doesNotMatch(await response.text(), /A newly published program|Old directory/);
    }
    if (['staff-error', 'chairman-error'].includes(mode)) assert.equal((await f.read('/programs/new-program/')).status, 200, 'Program rendering does not depend on unrelated public content');
  }
});

test('a stalled origin body returns retryable noindex 503 within the eight-second deadline', { timeout: 12000 }, async t => {
  const f = await fixture(t);
  await f.change({ create: sample, mode: 'body-stall' });
  const started = Date.now();
  const response = await f.read('/programs/new-program/');
  const elapsed = Date.now() - started;
  assert.equal(response.status, 503);
  assert.ok(elapsed >= 7500 && elapsed < 11000, `Read deadline elapsed ${elapsed}ms`);
  assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
  assert.equal(response.headers.get('Retry-After'), '60');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.doesNotMatch(await response.text(), /برنامج جديد|Old directory|station-programs/);
});

test('chairman image discovery tracks both published language pages and excludes an unpublished message', async () => {
  const portrait = origin + '/media/chairman.webp';
  for (const chairman of [{ updated_at: '2026-01-20T12:00:00.000Z', photo_url: portrait }, null]) {
    const response = await renderProgramsPublic(new Request(origin + '/sitemap.xml'), {}, {
      async data() { return { programs: [], page: {} }; },
    }, { contentStore: {
      async publicData() { return { members: [], metadata: {} }; },
      async publicChairman() { return chairman; },
    } });
    assert.equal(response.status, 200);
    const document = new JSDOM(await response.text(), { contentType: 'application/xml' }).window.document;
    const entries = [...document.querySelectorAll('url')].filter(entry => entry.querySelector('loc')?.textContent.includes('/about/chairman-message/'));
    assert.equal(entries.length, chairman ? 2 : 0);
    for (const entry of entries) {
      assert.equal(entry.getElementsByTagNameNS('http://www.google.com/schemas/sitemap-image/1.1', 'loc')[0].textContent, portrait);
    }
  }
});
