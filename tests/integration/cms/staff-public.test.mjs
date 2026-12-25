import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { staffProfilePath } from '../../../shared/staff-profile.mjs';
import { TEAM_DIRECTORY_COPY, teamDirectoryPath } from '../../../shared/team-directory.mjs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const bundled = (await build({ entryPoints: ['server/cms/staff-public.mjs'], bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], target: 'es2022', logLevel: 'silent' })).outputFiles[0].text;
const SITE = 'https://rayanfm.net';
const shell = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title data-seo-prerender>Old About title</title><meta name="description" content="Old About description"><meta name="robots" content="noindex"><meta name="googlebot" content="noindex"><meta property="og:title" content="Old About"><meta name="twitter:title" content="Old About"><link rel="canonical" href="https://rayanfm.net/about/"><link rel="alternate" hreflang="en" href="https://rayanfm.net/en/about/"><script type="application/ld+json">{"old":true}</script><link rel="stylesheet" href="/assets/index-current.css"><script type="module" src="/assets/index-current.js"></script><script id="analytics">window.preserved=true</script></head><body><div id="app"><header id="site-header">Station header</header><main><h1>Old About snapshot</h1><p>Old staff biographies</p></main><footer id="site-footer">Station footer</footer><section id="persistent-player">Station player</section></div></body></html>';
const member = {
  id: 'Presenter_A-9', profileSlug: 'rayan_presenter', profileAliases: ['old_presenter'], nameAr: 'مقدمة الريان', nameEn: 'Rayan presenter', positionAr: 'إعداد وتقديم', positionEn: 'Producer and presenter',
  bio: { ar: '## الخبرة\n\n**برامج ثقافية** و[المحطة](https://rayanfm.net/).', en: '## Experience\n\n**Cultural programs** and [the station](https://rayanfm.net/).' },
  image: `${SITE}/media/presenter.webp`, active: true, speciality: 'Culture', experience: 'Ten years', programs: ['Morning show'],
  socialLinks: { instagram: 'https://www.instagram.com/rayanfm/', youtube: 'https://www.youtube.com/playlist?list=PLpublicEpisodes' },
  createdAt: '2026-01-01T12:00:00.000Z', updatedAt: '2026-01-02T12:00:00.000Z', privateNote: 'PRIVATE_PERSONAL_NOTE', updatedBy: 'PRIVATE_EDITOR',
};

async function fixture(t) {
  const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ compatibilityDate: '2026-11-20', modulesRoot: '/virtual', modules: [
    { type: 'ESModule', path: '/virtual/entry.mjs', contents: `
import {renderStaffPublic} from './staff-public.mjs';
let current=${JSON.stringify(member)},mode='',observed=[],reads=0;
export default {async fetch(request,env){
 const url=new URL(request.url);
 if(url.pathname==='/__fixture'){const change=await request.json();if(change.member!==undefined)current=change.member;if(change.mode!==undefined)mode=change.mode;return Response.json({observed,reads});}
 const store={async publicData(origin){reads++;if(origin!=='${SITE}')throw Error('visitor origin');if(mode==='storage-error')throw Error('PRIVATE_STORAGE_DETAIL');if(mode==='invalid-data')return {};return {teamInfo:{},members:Array.isArray(current)?current:current?[current]:[],metadata:{lastUpdated:'2026-01-02T12:00:00.000Z'}};}};
 return renderStaffPublic(request,env,store,{fetcher:async incoming=>{
   observed.push({url:incoming.url,method:incoming.method,credentials:incoming.credentials,redirect:incoming.redirect,headers:[...incoming.headers]});
   if(mode==='origin-error')throw Error('PRIVATE_ORIGIN_DETAIL');
   if(mode==='origin-redirect')return new Response(null,{status:302,headers:{Location:'https://untrusted.example/'}});
   if(mode==='too-large')return new Response('private',{headers:{'Content-Type':'text/html','Content-Length':'3000000'}});
   if(mode==='stream-too-large')return new Response('x'.repeat(2*1024*1024+1),{headers:{'Content-Type':'text/html'}});
   if(mode==='body-stall')return new Response(new ReadableStream({start(){}}),{headers:{'Content-Type':'text/html'}});
   return new Response(mode==='invalid-shell'?'<html><head></head><body>No application</body></html>':${JSON.stringify(shell)},{headers:{'Content-Type':'text/html; charset=utf-8','Permissions-Policy':'camera=()','Content-Security-Policy':"default-src 'self'"}});
 }});
}};` }, { type: 'ESModule', path: '/virtual/staff-public.mjs', contents: bundled },
  ] }] }));
  t.after(() => mf.dispose());
  const change = async value => (await mf.dispatchFetch(`${SITE}/__fixture`, { method: 'POST', body: JSON.stringify(value) })).json();
  return { change, read: (path, options = {}, host = SITE) => mf.dispatchFetch(host + path, { redirect: 'manual', ...options }) };
}
const documentOf = async response => new JSDOM(await response.text()).window.document;

test('Team pages show every current active CMS profile with one heading, localized links and fresh directory SEO', async t => {
  const f = await fixture(t);
  const added = { ...member, id: 'new-employee', profileSlug: 'new_employee', profileAliases: [], nameAr: 'عضو جديد', nameEn: 'New employee', sortOrder: -1, image: '', bio: { ar: '', en: '' }, socialLinks: {} };
  await f.change({ member: [member, added, { ...member, id: 'archived', profileSlug: 'archived_employee', profileAliases: [], active: false }] });
  for (const locale of ['ar', 'en']) {
    const path = teamDirectoryPath(locale), response = await f.read(path);
    assert.equal(response.status, 200); assert.doesNotMatch(response.headers.get('X-Robots-Tag'), /noindex/);
    const d = await documentOf(response);
    assert.equal(d.documentElement.lang, locale); assert.equal(d.documentElement.dir, locale === 'ar' ? 'rtl' : 'ltr');
    assert.equal(d.querySelectorAll('h1').length, 1); assert.equal(d.querySelector('h1').textContent, TEAM_DIRECTORY_COPY[locale].heading);
    assert.equal(d.querySelector('.staff-description').textContent, TEAM_DIRECTORY_COPY[locale].description);
    assert.equal(d.querySelectorAll('.staff-card').length, 2);
    assert.equal(d.querySelector('.staff-name a').getAttribute('href'), staffProfilePath(added, locale));
    assert.equal(d.querySelector('.staff-name a').textContent, locale === 'en' ? added.nameEn : added.nameAr);
    assert.equal(d.querySelector('[data-member-id="archived"]'), null);
    assert.ok(d.querySelector('.staff-photo-fallback')); assert.ok(d.querySelector(`img[src="${member.image}"]`));
    assert.ok(d.querySelector('.staff-bio strong')); assert.equal(d.querySelectorAll('.staff-social-link').length, 2);
    assert.equal(d.querySelector('link[rel=canonical]').href, SITE + path);
    assert.equal(d.querySelector('link[hreflang=en]').href, SITE + teamDirectoryPath('en'));
    assert.equal(d.querySelector('meta[property="og:type"]').content, 'website');
    const graph = JSON.parse(d.querySelector('[data-seo-schema]').textContent)['@graph'];
    assert.equal(graph.find(node => node['@type'] === 'CollectionPage').url, SITE + path);
    assert.deepEqual(graph.find(node => node['@type'] === 'ItemList').itemListElement.map(item => item.url), [added, member].map(item => SITE + staffProfilePath(item, locale)));
    assert.ok(d.querySelector('#site-header')); assert.ok(d.querySelector('#site-footer')); assert.ok(d.querySelector('#persistent-player'));
    assert.doesNotMatch(d.documentElement.outerHTML, /PRIVATE_|Old About|archived_employee/);
  }
  await f.change({ member: [added] });
  let d = await documentOf(await f.read('/en/team/'));
  assert.equal(d.querySelectorAll('.staff-card').length, 1); assert.equal(d.querySelector('.staff-name').textContent, added.nameEn);
  await f.change({ member: null }); d = await documentOf(await f.read('/team/'));
  assert.equal(d.querySelectorAll('.staff-card').length, 0); assert.ok(d.querySelector('.staff-empty'));
  assert.equal(JSON.parse(d.querySelector('[data-seo-schema]').textContent)['@graph'].find(node => node['@type'] === 'ItemList').numberOfItems, 0);
});

test('Team directory slash, host and language aliases redirect while HEAD, errors and methods stay correct', async t => {
  const f = await fixture(t);
  for (const [path, host, target] of [['/team?campaign=radio', SITE, '/team/?campaign=radio'], ['/en/team/', 'https://www.rayanfm.net', '/en/team/'], ['/team/?lang=en&source=radio', SITE, '/en/team/?source=radio']]) {
    const response = await f.read(path, {}, host); assert.equal(response.status, 308); assert.equal(response.headers.get('Location'), SITE + target);
  }
  assert.equal((await f.change({})).reads, 0, 'Directory canonical redirects never query staff');
  assert.equal(await (await f.read('/team/', { method: 'HEAD' })).text(), '');
  assert.equal((await f.read('/en/team/', { method: 'POST' })).status, 405);
  for (const mode of ['storage-error', 'invalid-data', 'origin-error', 'invalid-shell']) {
    await f.change({ mode }); const response = await f.read('/en/team/');
    assert.equal(response.status, 503); assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
    assert.doesNotMatch(await response.text(), /PRIVATE_|Rayan presenter|Old About/);
  }
});

test('new CMS employees have complete current Arabic and English HTML, stable URLs and shared ProfilePage SEO immediately', async t => {
  const f = await fixture(t);
  for (const locale of ['ar', 'en']) {
    const path = staffProfilePath(member, locale);
    const response = await f.read(path + '?utm_source=radio', { headers: { Cookie: 'private=secret', Authorization: 'Bearer secret', 'User-Agent': 'Googlebot' } });
    assert.equal(response.status, 200);
    assert.doesNotMatch(response.headers.get('X-Robots-Tag'), /noindex/);
    assert.equal(response.headers.get('Permissions-Policy'), 'camera=()');
    assert.match(response.headers.get('Content-Security-Policy'), /^default-src 'self'; script-src 'self' 'nonce-[^']+'; style-src 'self' 'nonce-[^']+'$/);
    const d = await documentOf(response), name = locale === 'en' ? member.nameEn : member.nameAr;
    assert.equal(d.documentElement.lang, locale); assert.equal(d.documentElement.dir, locale === 'ar' ? 'rtl' : 'ltr');
    assert.equal(d.querySelectorAll('h1').length, 1); assert.equal(d.querySelector('h1').textContent, name);
    assert.equal(d.querySelector('.staff-profile-bio h3').textContent, locale === 'en' ? 'Experience' : 'الخبرة');
    assert.ok(d.querySelector('.staff-profile-bio strong')); assert.equal(d.querySelector('.staff-profile-bio a').href, SITE + '/');
    assert.equal(d.querySelector('.staff-profile-photo').src, member.image); assert.equal(d.querySelector('.staff-profile-photo').alt, name);
    assert.equal(d.querySelector('.staff-profile-photo').getAttribute('fetchpriority'), 'high');
    assert.equal(d.querySelector('.staff-profile-facts'), null);
    assert.doesNotMatch(d.querySelector('main').textContent, /Ten years|Morning show/);
    assert.equal(d.querySelector('[data-platform="instagram"]').href, member.socialLinks.instagram);
    assert.equal(d.querySelector('[data-platform="youtube"]').href, member.socialLinks.youtube);
    assert.equal(d.querySelectorAll('.staff-social-link svg').length, 2);
    assert.equal(d.querySelector('link[rel="canonical"]').href, SITE + path);
    assert.equal(d.querySelectorAll('title').length, 1); assert.equal(d.querySelectorAll('meta[name="description"]').length, 1);
    assert.equal(d.querySelectorAll('meta[name="googlebot"]').length, 0);
    assert.equal(d.querySelectorAll('script[type="application/ld+json"]').length, 1);
    assert.equal(d.querySelector('link[hreflang="ar"]').href, SITE + staffProfilePath(member));
    assert.equal(d.querySelector('link[hreflang="en"]').href, SITE + staffProfilePath(member, 'en'));
    assert.equal(d.querySelector('link[hreflang="x-default"]').href, SITE + staffProfilePath(member));
    const graph = JSON.parse(d.querySelector('[data-seo-schema]').textContent)['@graph'], profile = graph.find(node => node['@type'] === 'ProfilePage'), person = graph.find(node => node['@type'] === 'Person');
    assert.equal(profile.url, SITE + path); assert.equal(profile.dateModified, member.updatedAt); assert.equal(profile.dateCreated, member.createdAt);
    assert.equal(profile.mainEntity['@id'], `${SITE}/team/${member.id}/#person`); assert.equal(person.name, name);
    assert.equal(person.identifier, member.id); assert.equal(person.image, member.image);
    assert.deepEqual(person.sameAs, [member.socialLinks.instagram], 'Episode collections remain content links, not identity claims');
    assert.ok(d.querySelector('#site-header')); assert.ok(d.querySelector('#site-footer')); assert.ok(d.querySelector('#persistent-player'));
    assert.ok(d.querySelector('script[src="/assets/index-current.js"]')); assert.ok(d.querySelector('link[href="/assets/index-current.css"]'));
    assert.match(d.querySelector('#analytics').textContent, /preserved/);
    assert.match(d.querySelector('style[data-seo-prerender]').textContent, /\.staff-profile-layout/);
    assert.doesNotMatch(d.querySelector('main').textContent, /Old About|Old staff|PRIVATE_/);
  }
  const { observed } = await f.change({});
  assert.deepEqual(observed, ['/about/', '/en/about/'].map(path => ({ url: SITE + path, method: 'GET', redirect: 'manual', headers: [['accept', 'text/html']] })));
  const changed = { ...member, nameEn: 'Renamed presenter', profileSlug: 'renamed_presenter', profileAliases: [member.profileSlug, ...member.profileAliases], bio: { ...member.bio, en: 'Updated **biography** from the CMS.' }, updatedAt: '2026-01-03T12:00:00.000Z' };
  await f.change({ member: changed });
  const old = await f.read(staffProfilePath(member, 'en')); assert.equal(old.status, 308); assert.equal(old.headers.get('Location'), SITE + staffProfilePath(changed, 'en'));
  const updated = await documentOf(await f.read(staffProfilePath(changed, 'en')));
  assert.equal(updated.querySelector('h1').textContent, changed.nameEn); assert.match(updated.querySelector('.staff-profile-bio').textContent, /Updated biography/);
  assert.equal(updated.querySelector('link[rel="canonical"]').href, SITE + staffProfilePath(changed, 'en'));
  assert.equal(JSON.parse(updated.querySelector('[data-seo-schema]').textContent)['@graph'][0].dateModified, changed.updatedAt);
});

test('only published active identities resolve and invalid identifiers never query staff or static origin', async t => {
  const f = await fixture(t);
  for (const path of ['/team/a%2fb/', '/team/rayan_presenter%2Fprivate/', '/team/%00/', '/team/%ZZ/', '/team/' + 'a'.repeat(161) + '/', '/team/a.b/', '/en/team/../private/']) {
    const response = await f.read(path); assert.equal(response.status, 404, path); assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
  }
  let state = await f.change({}); assert.equal(state.reads, 0); assert.deepEqual(state.observed, []);
  for (const value of [null, { ...member, active: false }, { ...member, deleted: true }]) {
    await f.change({ member: value });
    const response = await f.read(staffProfilePath(member)); assert.equal(response.status, 404);
    assert.doesNotMatch(await response.text(), /Rayan presenter|PRIVATE_|مقدمة الريان/);
  }
  state = await f.change({}); assert.deepEqual(state.observed, []);
});

test('canonical slash, host and encoding redirects preserve case and campaign query while HEAD and unsupported methods are correct', async t => {
  const f = await fixture(t);
  for (const [path, host] of [[`/team/${member.id}?campaign=radio`, SITE], [`/en/team/${member.id}/?campaign=radio`, 'https://www.rayanfm.net'], ['/team/%50resenter_A-9/?campaign=radio', SITE]]) {
    const response = await f.read(path, {}, host); assert.equal(response.status, 308);
    assert.equal(response.headers.get('Location'), SITE + staffProfilePath(member, path.startsWith('/en') ? 'en' : 'ar') + '?campaign=radio');
  }
  const head = await f.read(staffProfilePath(member), { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(await head.text(), '');
  const unsupported = await f.read(`/team/${member.id}/`, { method: 'POST' }); assert.equal(unsupported.status, 405); assert.equal(unsupported.headers.get('Allow'), 'GET, HEAD');
  assert.match(unsupported.headers.get('X-Robots-Tag'), /noindex/);
  assert.equal((await f.read(`/team/${member.id.toLowerCase()}/`)).status, 404);
});

test('legacy IDs and previous name aliases permanently redirect to the published name URL in both languages', async t => {
  const f = await fixture(t);
  for (const locale of ['ar', 'en']) {
    const prefix = locale === 'en' ? '/en' : '';
    for (const identifier of [member.id, 'old_presenter', 'RAYAN_PRESENTER']) {
      const response = await f.read(`${prefix}/team/${identifier}/?source=shared`);
      assert.equal(response.status, 308);
      assert.equal(response.headers.get('Location'), SITE + staffProfilePath(member, locale) + '?source=shared');
      assert.equal(await response.text(), '');
    }
  }
  const head = await f.read(`/team/${member.id}/`, { method: 'HEAD' });
  assert.equal(head.status, 308); assert.equal(head.headers.get('Location'), SITE + staffProfilePath(member));
  const state = await f.change({}); assert.deepEqual(state.observed, [], 'Redirects never render a legacy profile document');
});

test('the dedicated employee sitemap publishes only canonical name URLs and current bilingual alternates', async t => {
  const f = await fixture(t);
  const response = await f.read('/team/sitemap.xml');
  assert.equal(response.status, 200); assert.match(response.headers.get('Content-Type'), /application\/xml/);
  const d = new JSDOM(await response.text(), { contentType: 'application/xml' }).window.document;
  assert.equal(d.querySelectorAll('parsererror').length, 0);
  const entries = [...d.querySelectorAll('url')];
  assert.deepEqual(entries.map(entry => entry.querySelector('loc').textContent), [SITE + teamDirectoryPath(), SITE + teamDirectoryPath('en'), SITE + staffProfilePath(member), SITE + staffProfilePath(member, 'en')]);
  for (const entry of entries.slice(2)) {
    assert.equal(entry.querySelector('lastmod').textContent, member.updatedAt);
    assert.deepEqual(Object.fromEntries([...entry.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')].map(link => [link.getAttribute('hreflang'), link.getAttribute('href')])), {
      ar: SITE + staffProfilePath(member), en: SITE + staffProfilePath(member, 'en'), 'x-default': SITE + staffProfilePath(member),
    });
  }
  assert.doesNotMatch(d.documentElement.outerHTML, /Presenter_A-9|old_presenter|PRIVATE_/);
  assert.equal(await (await f.read('/team/sitemap.xml', { method: 'HEAD' })).text(), '');
  assert.equal((await f.read('/team/sitemap.xml', { method: 'POST' })).status, 405);
  const mirror = await f.read('/team/sitemap.xml', {}, 'https://www.rayanfm.net');
  assert.equal(mirror.status, 308); assert.equal(mirror.headers.get('Location'), SITE + '/team/sitemap.xml');
  await f.change({ member: { ...member, active: false } });
  const archived = new JSDOM(await (await f.read('/team/sitemap.xml')).text(), { contentType: 'application/xml' }).window.document;
  assert.deepEqual([...archived.querySelectorAll('url loc')].map(node => node.textContent), [SITE + teamDirectoryPath(), SITE + teamDirectoryPath('en')]);
  assert.deepEqual((await f.change({})).observed, [], 'Sitemaps never fetch the static shell');
});

test('a persisted 160-character name slug remains a readable canonical profile and enters the snapshot and sitemap', async t => {
  const f = await fixture(t), current = { ...member, profileSlug: 'a'.repeat(160), profileAliases: [member.profileSlug] };
  await f.change({ member: current });
  const path = staffProfilePath(current, 'en'), response = await f.read(path);
  assert.equal(response.status, 200);
  const d = await documentOf(response);
  assert.equal(d.querySelector('h1').textContent, member.nameEn);
  assert.equal(d.querySelector('link[rel="canonical"]').href, SITE + path);
  const snapshot = await (await f.read('/staff-snapshot.json')).json();
  assert.equal(snapshot.members[0].profileSlug, current.profileSlug);
  const sitemap = await (await f.read('/team/sitemap.xml')).text();
  assert.ok(sitemap.includes(SITE + path));
  assert.ok(!sitemap.includes(`/team/${member.id}/`));
});

test('hostile names, biographies, photographs and social URLs remain safe while legacy extras stay absent from the page', async t => {
  const f = await fixture(t), hostile = '</script><script id="injected">alert(1)</script>';
  await f.change({ member: { ...member, nameEn: hostile, image: 'javascript:alert(1)', bio: { ...member.bio, en: '# Biography\n\n<img src=x onerror=alert(1)>\n\n**Safe text**' }, speciality: '<iframe src=x>', programs: [hostile], socialLinks: { instagram: 'https://evil.example/profile', youtube: 'javascript:alert(1)' } } });
  const d = await documentOf(await f.read(staffProfilePath(member, 'en')));
  assert.equal(d.querySelector('h1').textContent, hostile); assert.equal(d.querySelectorAll('h1').length, 1);
  assert.equal(d.querySelectorAll('#injected,iframe,img[onerror],.staff-social-link,.staff-profile-photo').length, 0);
  assert.ok(d.querySelector('.staff-profile-initials')); assert.ok(d.querySelector('.staff-profile-bio strong'));
  assert.match(d.querySelector('.staff-profile-bio').textContent, /<img src=x onerror=alert\(1\)>/);
  const graph = JSON.parse(d.querySelector('[data-seo-schema]').textContent)['@graph'];
  assert.equal(graph.find(node => node['@type'] === 'Person').name, hostile);
  assert.equal(graph.find(node => node['@type'] === 'Person').image, undefined);
  assert.doesNotMatch(d.documentElement.outerHTML, /PRIVATE_/);
});

test('broken public data or static shells fail temporarily without exposing stale profiles or provider details', async t => {
  const f = await fixture(t);
  for (const mode of ['storage-error', 'invalid-data', 'origin-error', 'origin-redirect', 'too-large', 'stream-too-large', 'invalid-shell']) {
    await f.change({ mode }); const response = await f.read(staffProfilePath(member, 'en'));
    assert.equal(response.status, 503, mode); assert.match(response.headers.get('X-Robots-Tag'), /noindex/); assert.equal(response.headers.get('Retry-After'), '60');
    assert.doesNotMatch(await response.text(), /PRIVATE_|Rayan presenter|Old staff|Old About/);
    assert.equal(await (await f.read(staffProfilePath(member, 'en'), { method: 'HEAD' })).text(), '');
  }
});

test('the live public staff snapshot is current, noindex, allowlisted and removes archived employees without a rebuild', async t => {
  const f = await fixture(t);
  let response = await f.read('/staff-snapshot.json');
  assert.equal(response.status, 200); assert.match(response.headers.get('Content-Type'), /application\/json/); assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
  let value = await response.json(); assert.equal(value.members[0].id, member.id); assert.equal(value.members[0].updatedAt, member.updatedAt);
  assert.equal(value.members[0].profileSlug, member.profileSlug); assert.deepEqual(value.members[0].profileAliases, member.profileAliases);
  assert.doesNotMatch(JSON.stringify(value), /\/team\/Presenter_A-9\//);
  assert.doesNotMatch(JSON.stringify(value), /PRIVATE_|privateNote|updatedBy/);
  await f.change({ member: { ...member, nameEn: 'Latest profile name', updatedAt: '2026-01-03T12:00:00.000Z' } });
  value = await (await f.read('/staff-snapshot.json')).json(); assert.equal(value.members[0].nameEn, 'Latest profile name');
  await f.change({ member: { ...member, active: false } });
  value = await (await f.read('/staff-snapshot.json')).json(); assert.deepEqual(value.members, []); assert.equal(value.metadata.totalMembers, 0);
  const state = await f.change({}); assert.deepEqual(state.observed, [], 'A JSON snapshot never reads the static shell');
  assert.equal(await (await f.read('/staff-snapshot.json', { method: 'HEAD' })).text(), '');
  assert.equal((await f.read('/staff-snapshot.json', { method: 'POST' })).status, 405);
  response = await f.read('/staff-snapshot.json', {}, 'https://www.rayanfm.net'); assert.equal(response.status, 308); assert.equal(response.headers.get('Location'), SITE + '/staff-snapshot.json');
  await f.change({ mode: 'storage-error' }); response = await f.read('/staff-snapshot.json'); assert.equal(response.status, 503); assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
});

test('a stalled static About body is bounded by the eight-second deadline', async t => {
  const f = await fixture(t); await f.change({ mode: 'body-stall' });
  const started = Date.now(), response = await f.read(staffProfilePath(member));
  assert.equal(response.status, 503); assert.ok(Date.now() - started < 11000); assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
});
