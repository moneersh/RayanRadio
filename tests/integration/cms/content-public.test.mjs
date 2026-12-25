import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { JSDOM } from 'jsdom';
import { TEAM_DIRECTORY_COPY, teamDirectoryPath } from '../../../shared/team-directory.mjs';
import { build } from 'esbuild';
import { build as buildBreakingNews } from 'esbuild';

const markdownModule = (await build({ entryPoints: ['shared/article-markdown.mjs'], bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], target: 'es2022', logLevel: 'silent' })).outputFiles[0].text;

const origin = 'https://rayanfm.net';
const shell = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title data-seo-prerender>Rayan FM</title><meta name="robots" content="noindex"><meta name="googlebot" content="noindex"><link rel="canonical" href="https://rayanfm.net/PATH"><link rel="stylesheet" href="/assets/main-hashed.css"><script type="module" src="/assets/main-hashed.js"></script><script id="analytics">window.analyticsPreserved=true</script><script data-seo-prerender type="application/ld+json" data-seo-schema>SCHEMA</script></head><body><div id="app"><header id="site-header">Station header</header><main>CONTENT</main><footer id="site-footer">Station footer</footer></div></body></html>`;
const home = '<h1>Rayan FM 90.2</h1><section id="station-programs"><p>Old program snapshot</p></section><section id="news-feature"><a href="/news/">Latest station news</a></section>';
const about = '<h1>About Rayan FM</h1><nav class="section-nav"><a href="#team">Our team</a><a href="#chairman-message">Old chairman link</a></nav><div data-about-section="chairman-message" style="display:none"><section id="chairman-message"><h2>Chairman</h2><button aria-controls="chairman-message-panel">Read more</button><div id="chairman-message-panel" hidden>Old chairman snapshot</div></section></div><section id="team"><h2>Our team</h2><button aria-controls="team-panel">Read more</button><div id="team-panel" hidden>Old staff snapshot</div></section><section id="editorial">Existing station editorial standards</section>';
const teamInfo = { titleAr: 'فريق الريان', titleEn: 'Our team', descriptionAr: 'فريقنا من لوحة الإدارة', descriptionEn: 'Meet our presenters and producers.' };
const staff = { nameAr: 'مقدمة جديدة', nameEn: 'New presenter', positionAr: 'مقدمة برامج', positionEn: 'Program presenter', bioAr: 'سيرة جديدة منشورة', bioEn: 'A newly published biography.', image: '/media/presenter.webp', sortOrder: 0, socialLinks: { instagram: 'https://www.instagram.com/rayanfm/' } };
const chairman = { name_ar: 'رئيس الإذاعة', name_en: 'Station chairman', message_ar: 'كلمة منشورة جديدة\n\nالفقرة الثانية', message_en: 'A newly published statement.\n\nA second paragraph.', photo_url: '/media/chairman.webp', translation_status: 'current' };
const page = { title: 'برامج الريان', titleEn: 'Current radio programs', description: 'البرامج والمواعيد', descriptionEn: 'Our programs and broadcast schedules.', note: 'استمع مباشرة', noteEn: 'Listen live.' };
const program = { title: 'برنامج جديد', titleEn: 'New radio program', slug: 'new-radio-program', description: 'وصف البرنامج الجديد', descriptionEn: 'A new program from the CMS.', host: 'مقدم البرنامج', hostEn: 'Current presenter', schedule: 'كل يوم أربعاء', scheduleEn: 'Every Wednesday', image: '/media/program.webp', category: 'heritage', categoryLabel: 'تراث', categoryLabelEn: 'Heritage', duration: 'ساعة', durationEn: 'One hour', frequency: 'أسبوعياً', frequencyEn: 'Weekly', tags: ['ثقافة'], tagsEn: ['Culture'], playlistId: '', seoDescription: '', seoDescriptionEn: '', isActive: true, sortOrder: 0 };

const breakingNewsModule = (await buildBreakingNews({ entryPoints: ['server/cms/breaking-news-public.mjs'], bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], target: 'es2022', logLevel: 'silent' })).outputFiles[0].text;

async function fixture(t) {
  const paths = ['server/cms/content-public.mjs', 'server/cms/programs-public.mjs', 'server/cms/programs.mjs', 'server/cms/store.mjs', 'server/cms/errors.mjs', 'shared/staff-social-links.mjs', 'shared/staff-profile.mjs', 'shared/team-directory.mjs', 'shared/content-discovery.mjs', 'shared/news-discovery.mjs', 'shared/indexable-pages.mjs'];
  const files = paths.map(path => ({ type: 'ESModule', path: `/virtual/${path}`, contents: readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8') }));
  files.push({ type: 'ESModule', path: '/virtual/shared/article-markdown.mjs', contents: markdownModule });
  files.push({ type: 'ESModule', path: '/virtual/server/cms/breaking-news-public.mjs', contents: breakingNewsModule });
  const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ compatibilityDate: '2026-11-20', modulesRoot: '/virtual', d1Databases: ['CMS_DB'], modules: [{ type: 'ESModule', path: '/virtual/server/cms/entry.mjs', contents: `
    import { renderContentPublic } from './content-public.mjs';
    import { CmsStore } from './store.mjs';
    import { ProgramsStore, programInput } from './programs.mjs';
    let mode = '', observed = [], modified = Date.parse('2026-01-01T12:00:00Z');
    export default { async fetch(request, env) {
      const url = new URL(request.url), store = new CmsStore(env.CMS_DB, { now: () => modified }), programs = new ProgramsStore(env.CMS_DB, { now: () => modified });
      if (url.pathname === '/__fixture') {
        const action = await request.json();
        if (action.mode !== undefined) mode = action.mode;
        if (action.modified !== undefined) modified = action.modified;
        let result = null;
        if (action.createStaff) result = await store.create(action.createStaff, 'test-editor');
        if (action.updateStaff) result = await store.update(action.updateStaff.id, action.updateStaff.input, 'test-editor');
        if (action.archiveStaff) await store.archive(action.archiveStaff.id, action.archiveStaff.revision, 'test-editor');
        if (action.saveChairman) result = await store.saveChairman(action.saveChairman, 'test-editor');
        if (action.publishChairman) result = await store.publishChairman(action.publishChairman, 'test-editor');
        if (action.createProgram) result = await programs.create(programInput(action.createProgram), 'test-editor');
        if (action.archiveProgram) await programs.archive(action.archiveProgram.id, action.archiveProgram.revision, 'test-editor');
        return Response.json({ result, observed });
      }
      const contentStore = mode === 'storage-error' ? { publicData() { throw Error('private provider detail'); }, publicChairman() { throw Error('private provider detail'); } }
        : mode === 'invalid-staff' ? { publicData() { return Promise.resolve({}); }, publicChairman() { return Promise.resolve(null); } } : store;
      const programsStore = mode === 'storage-error' ? { data() { throw Error('private provider detail'); } }
        : mode === 'invalid-programs' ? { data() { return { programs: [] }; } } : programs;
      return renderContentPublic(request, env, contentStore, { programsStore, fetcher: async incoming => {
        observed.push({ url: incoming.url, method: incoming.method, redirect: incoming.redirect, headers: [...incoming.headers] });
        if (mode === 'origin-error') throw Error('private provider detail');
        if (mode === 'origin-redirect') return new Response(null, { status: 302, headers: { Location: 'https://untrusted.example/?secret=hidden' } });
        if (mode === 'too-large') return new Response('private', { headers: { 'Content-Type': 'text/html', 'Content-Length': '3000000' } });
        if (mode === 'stream-too-large') return new Response('x'.repeat(2*1024*1024+1), { headers: { 'Content-Type': 'text/html' } });
        if (mode === 'body-stall') return new Response(new ReadableStream({ start() {} }), { headers: { 'Content-Type': 'text/html' } });
        const pathname = new URL(incoming.url).pathname;
        const graph = [{ '@type': 'RadioStation', '@id': '${origin}/#station', name: 'Rayan FM' }, { '@type': 'WebPage', '@id': '${origin}' + pathname + '#webpage' }, { '@type': 'ItemList', '@id': '${origin}' + pathname + '#station-programs', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Deleted program', url: '${origin}/programs/deleted-program/' }] }];
        if (mode === 'fresh-home') graph.pop();
        const initial = ${JSON.stringify(shell)}.replace('PATH', pathname).replace('SCHEMA', mode === 'invalid-schema' ? 'invalid JSON' : JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })).replace('CONTENT', pathname.endsWith('/about/') ? ${JSON.stringify(about)} : mode === 'fresh-home' ? ${JSON.stringify(home.replace('<section id="station-programs"><p>Old program snapshot</p></section>', ''))} : ${JSON.stringify(home)});
        return new Response(mode === 'invalid-shell' ? '<html><head></head><body>Missing application</body></html>' : initial, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Permissions-Policy': 'camera=()' } });
      } });
    } };` }, ...files] }] }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('CMS_DB');
  await db.exec("CREATE TABLE cms_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE cms_staff(id TEXT PRIMARY KEY,name_en TEXT NOT NULL,name_ar TEXT NOT NULL,position_en TEXT NOT NULL,position_ar TEXT NOT NULL,bio_en TEXT NOT NULL,bio_ar TEXT NOT NULL,image TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,social_links_json TEXT NOT NULL DEFAULT '{}',revision INTEGER NOT NULL DEFAULT 1,active INTEGER NOT NULL DEFAULT 1,extras_json TEXT NOT NULL DEFAULT '{}',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL); CREATE TABLE cms_chairman_message(id INTEGER PRIMARY KEY,name_ar TEXT NOT NULL,name_en TEXT NOT NULL,message_ar TEXT NOT NULL DEFAULT '',message_en TEXT NOT NULL DEFAULT '',photo_url TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'draft',translation_status TEXT NOT NULL DEFAULT 'current',revision INTEGER NOT NULL DEFAULT 1,published_revision INTEGER,published_at INTEGER,first_published_at INTEGER,last_published_at INTEGER,published_by TEXT,version INTEGER NOT NULL DEFAULT 0,created_at INTEGER,published_json TEXT,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL); CREATE TABLE cms_programs(id TEXT PRIMARY KEY,slug TEXT NOT NULL,content_json TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,deleted INTEGER NOT NULL DEFAULT 0,sort_order INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL); CREATE TABLE cms_programs_page(id INTEGER PRIMARY KEY,content_json TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL);");
  await db.batch([
    db.prepare('INSERT INTO cms_settings(key,value) VALUES(?,?)').bind('teamInfo', JSON.stringify(teamInfo)),
    db.prepare('INSERT INTO cms_settings(key,value) VALUES(?,?)').bind('departments', '[]'),
    db.prepare('INSERT INTO cms_programs_page(id,content_json,updated_at,updated_by) VALUES(1,?,?,?)').bind(JSON.stringify(page), Date.parse('2026-01-01T12:00:00Z'), 'test-editor'),
    db.prepare('INSERT INTO cms_chairman_message(id,name_ar,name_en,updated_at,updated_by) VALUES(1,?,?,?,?)').bind(chairman.name_ar, chairman.name_en, Date.parse('2026-01-01T12:00:00Z'), 'test-editor'),
  ]);
  const change = async action => {
    const response = await mf.dispatchFetch(`${origin}/__fixture`, { method: 'POST', body: JSON.stringify(action), headers: { 'Content-Type': 'application/json' } });
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  return { change, read: (path, options, host = origin) => mf.dispatchFetch(host + path, { redirect: 'manual', ...options }) };
}

const documentOf = async response => new JSDOM(await response.text()).window.document;

test('published chairman statements retain safe Markdown and contextual headings while team content has its own directory', async t => {
  const f = await fixture(t);
  await f.change({ createStaff: { ...staff, bioAr: '## الخبرة\n\n**إعداد البرامج** و[المحطة](https://rayanfm.net/).', bioEn: '## Experience\n\n**Program production** and [the station](https://rayanfm.net/).' } });
  const { result: draft } = await f.change({ saveChairman: { ...chairman, revision: 1,
    message_ar: '## رسالتنا\n\n**صوت المجتمع**\n\n- الثقافة\n- التراث\n\n<script>alert(1)</script>',
    message_en: '## Our mission\n\n**Community voices**\n\n- Culture\n- Heritage\n\n<script>alert(1)</script>' } });
  await f.change({ publishChairman: draft.revision });
  for (const [prefix, bioHeading, messageHeading] of [['', 'الخبرة', 'رسالتنا'], ['/en', 'Experience', 'Our mission']]) {
    const document = await documentOf(await f.read(`${prefix}/about/`));
    assert.equal(document.querySelector('.cms-public-bio'), null);
    assert.doesNotMatch(document.querySelector('#team').textContent, new RegExp(bioHeading));
    assert.equal(document.querySelector('.cms-public-statement h3').textContent, messageHeading);
    assert.equal(document.querySelectorAll('.cms-public-statement li').length, 2);
    assert.equal(document.querySelectorAll('.cms-public-statement script').length, 0);
    assert.equal(document.querySelectorAll('h1').length, 1);
  }
});

test('home HTML omits programs while preserving the complete site shell', async t => {
  const f = await fixture(t);
  const { result: created } = await f.change({ createProgram: program });
  const response = await f.read('/en/?campaign=radio', { headers: { Cookie: 'private=secret', Authorization: 'Bearer private', 'User-Agent': 'Googlebot' } });
  assert.equal(response.status, 200);
  assert.doesNotMatch(response.headers.get('X-Robots-Tag'), /noindex/);
  assert.equal(response.headers.get('Permissions-Policy'), 'camera=()');
  const document = await documentOf(response);
  assert.equal(document.querySelector('#station-programs'), null);
  assert.doesNotMatch(document.querySelector('main').textContent, /New radio program|Current presenter|Every Wednesday/);
  assert.ok(document.querySelector('script[src="/assets/main-hashed.js"]'));
  assert.ok(document.querySelector('link[href="/assets/main-hashed.css"]'));
  assert.ok(document.querySelector('#site-header')); assert.ok(document.querySelector('#site-footer'));
  assert.match(document.querySelector('#analytics').textContent, /analyticsPreserved/);
  assert.ok(document.querySelector('#news-feature a'));
  assert.equal(document.querySelectorAll('meta[name="robots"]').length, 1);
  assert.equal(document.querySelectorAll('meta[name="googlebot"]').length, 0);
  assert.doesNotMatch(document.querySelector('main').textContent, /Old program snapshot/);
  const graph = JSON.parse(document.querySelector('[data-seo-schema]').textContent)['@graph'];
  assert.equal(graph.find(node => node['@type'] === 'RadioStation').name, 'Rayan FM');
  assert.equal(graph.find(node => node['@type'] === 'WebPage')['@id'], `${origin}/en/#webpage`);
  assert.equal(graph.some(node => node['@type'] === 'ItemList'), false);
  assert.doesNotMatch(document.querySelector('[data-seo-schema]').textContent, /Deleted program|deleted-program/);
  const { observed } = await f.change({});
  assert.deepEqual(observed, [{ url: `${origin}/en/`, method: 'GET', redirect: 'manual', headers: [['accept', 'text/html']] }]);
  await f.change({ archiveProgram: { id: created.id, revision: created.revision } });
  const empty = await documentOf(await f.read('/'));
  assert.equal(empty.querySelectorAll('.cms-program-card').length, 0);
  assert.doesNotMatch(empty.querySelector('main').textContent, /Old program snapshot|New radio program/);
  assert.equal(JSON.parse(empty.querySelector('[data-seo-schema]').textContent)['@graph'].some(node => node['@type'] === 'ItemList'), false);
  for (const mode of ['storage-error', 'invalid-programs', 'fresh-home']) {
    await f.change({ mode });
    const response = await f.read('/');
    assert.equal(response.status, 200, mode);
    assert.equal((await documentOf(response)).querySelector('#station-programs'), null);
  }
});

test('About keeps a visible bilingual Team link and legacy anchor without duplicating the public staff directory', async t => {
  const f = await fixture(t);
  const { result: created } = await f.change({ createStaff: staff });
  for (const locale of ['ar', 'en']) {
    const document = await documentOf(await f.read(locale === 'en' ? '/en/about/' : '/about/'));
    const team = document.querySelector('#team');
    assert.ok(team);
    assert.equal(team.querySelector('h2').id, 'staff-team-title');
    assert.equal(team.querySelector('h2').textContent, TEAM_DIRECTORY_COPY[locale].heading);
    assert.equal(team.querySelector('p').textContent, TEAM_DIRECTORY_COPY[locale].description);
    assert.equal(team.querySelector('a').getAttribute('href'), teamDirectoryPath(locale));
    assert.equal(team.querySelector('details.cms-public-team-more .cms-public-team-more-open').textContent, locale === 'en' ? 'Read more' : 'اقرأ المزيد');
    assert.equal(team.querySelector('details.cms-public-team-more .cms-public-team-more-close').textContent, locale === 'en' ? 'Show less' : 'عرض أقل');
    assert.equal(team.querySelector('[hidden]'), null);
    assert.equal(document.querySelectorAll('[data-member-id], #team-panel, .cms-public-staff-grid').length, 0);
    assert.doesNotMatch(document.querySelector('main').textContent, /New presenter|Program presenter|newly published biography|Old staff snapshot/);
    assert.equal(document.querySelector('.section-nav a[href="#team"]'), null);
    assert.ok(document.querySelector('.section-nav a[href="' + teamDirectoryPath(locale) + '"]'));
    assert.equal(document.querySelectorAll('h1').length, 1);
  }
  const { result: edited } = await f.change({ updateStaff: { id: created.id, input: { ...staff, nameEn: 'Edited presenter', revision: created.revision } } });
  await f.change({ archiveStaff: { id: edited.id, revision: edited.revision } });
  await f.change({ mode: 'invalid-staff' });
  const response = await f.read('/en/about/');
  assert.equal(response.status, 200, 'About no longer depends on a valid staff roster');
  const document = await documentOf(response);
  assert.equal(document.querySelector('#team a').getAttribute('href'), '/en/team/');
  assert.doesNotMatch(document.querySelector('#team').textContent, /Edited presenter|No staff profiles/);
});

test('About still displays only explicitly published chairman snapshots without rebuilds', async t => {
  const f = await fixture(t);
  let document = await documentOf(await f.read('/en/about/'));
  assert.equal(document.querySelector('#chairman-message-panel').textContent, '');
  assert.equal(document.querySelector('.section-nav a[href="#chairman-message"]'), null);
  assert.match(document.querySelector('[data-about-section="chairman-message"]').getAttribute('style'), /display:none/);
  const { result: draft } = await f.change({ saveChairman: { ...chairman, revision: 1 } });
  document = await documentOf(await f.read('/en/about/'));
  assert.doesNotMatch(document.querySelector('main').textContent, /newly published statement/);
  await f.change({ publishChairman: draft.revision });
  document = await documentOf(await f.read('/en/about/'));
  assert.match(document.querySelector('#chairman-message-panel').textContent, /newly published statement/);
  assert.match(document.querySelector('#chairman-message-panel').textContent, /second paragraph/);
  assert.equal(document.querySelector('#chairman-message-panel img').src, origin + '/media/chairman.webp');
  assert.equal(document.querySelectorAll('.section-nav a[href="#chairman-message"]').length, 1);
  assert.equal(document.querySelector('[data-about-section="chairman-message"]').hasAttribute('style'), false);
  assert.match(document.querySelector('#editorial').textContent, /Existing station editorial/);
  await f.change({ saveChairman: { ...chairman, message_en: 'Private draft statement.', revision: draft.revision + 1 } });
  document = await documentOf(await f.read('/en/about/'));
  assert.doesNotMatch(document.querySelector('main').textContent, /Old chairman snapshot|Private draft/);
  assert.match(document.querySelector('#chairman-message-panel').textContent, /newly published statement/);
  document = await documentOf(await f.read('/about/'));
  assert.match(document.querySelector('#chairman-message-panel').textContent, /كلمة منشورة جديدة/);
});

test('HTML escaping protects the published chairman statement and attributes', async t => {
  const f = await fixture(t), hostile = '<img src=x onerror="alert(1)">';
  const { result: draft } = await f.change({ saveChairman: { ...chairman, name_en: hostile, message_en: 'Words </p><script>alert(1)</script>', revision: 1 } });
  await f.change({ publishChairman: draft.revision });
  const document = await documentOf(await f.read('/en/about/'));
  assert.equal(document.querySelector('.cms-public-profile h3').textContent, hostile);
  assert.match(document.querySelector('#chairman-message-panel').textContent, /<script>alert\(1\)<\/script>/);
  assert.equal(document.querySelectorAll('#chairman-message-panel script, #chairman-message-panel [onerror]').length, 0);
});

test('origin and CMS failures return a temporary noindex response instead of stale or fabricated content', async t => {
  const f = await fixture(t);
  for (const mode of ['origin-error', 'origin-redirect', 'too-large', 'stream-too-large', 'invalid-shell', 'invalid-schema']) {
    await f.change({ mode });
    const response = await f.read('/');
    assert.equal(response.status, 503, mode);
    assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
    assert.equal(response.headers.get('Retry-After'), '60');
    assert.doesNotMatch(await response.text(), /Old program|private provider|secret|untrusted/);
  }
});

test('canonical hosts, supported methods, HEAD and crawler responses have consistent public behavior', async t => {
  const f = await fixture(t);
  const alias = await f.read('/en/about/?campaign=radio', {}, 'https://www.rayanfm.net');
  assert.equal(alias.status, 301); assert.equal(alias.headers.get('Location'), `${origin}/en/about/?campaign=radio`);
  const head = await f.read('/about/', { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  const method = await f.read('/', { method: 'POST' });
  assert.equal(method.status, 405); assert.equal(method.headers.get('Allow'), 'GET, HEAD');
  assert.equal((await f.read('/contact/')).status, 404);
  assert.equal((await f.read('/about')).status, 404);
  assert.equal((await f.read('/about/', {}, 'https://admin.rayanfm.net')).status, 404);
  const browser = await (await f.read('/about/', { headers: { 'User-Agent': 'Browser' } })).text();
  const crawler = await (await f.read('/about/', { headers: { 'User-Agent': 'Googlebot' } })).text();
  const withoutNonce = html => html.replace(/nonce="[^"]+"/g, 'nonce="trusted"');
  assert.equal(withoutNonce(crawler), withoutNonce(browser));
});

test('a stalled origin body is bounded by the eight-second read deadline', { timeout: 12000 }, async t => {
  const f = await fixture(t);
  await f.change({ mode: 'body-stall' });
  const started = Date.now(), response = await f.read('/');
  assert.equal(response.status, 503);
  assert.ok(Date.now() - started < 10000);
  assert.equal(response.headers.get('Retry-After'), '60');
});
