import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const bundled = (await build({ entryPoints: ['server/cms/staff-public.mjs'], bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], target: 'es2022', logLevel: 'silent' })).outputFiles[0].text;
const SITE = 'https://rayanfm.net';
const shell = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title data-seo-prerender>Old About title</title><meta name="description" content="Old About description"><meta name="robots" content="noindex"><meta name="googlebot" content="noindex"><meta property="og:title" content="Old About"><meta name="twitter:title" content="Old About"><link rel="canonical" href="https://rayanfm.net/about/"><link rel="alternate" hreflang="en" href="https://rayanfm.net/en/about/"><script type="application/ld+json">{"old":true}</script><link rel="stylesheet" href="/assets/index-current.css"><script type="module" src="/assets/index-current.js"></script><script id="analytics">window.preserved=true</script></head><body><div id="app"><header id="site-header">Station header</header><main><h1>Old About snapshot</h1><p>Old staff biographies</p></main><footer id="site-footer">Station footer</footer><section id="persistent-player">Station player</section></div></body></html>';
const member = {
  id: 'Presenter_A-9', nameAr: 'مقدمة الريان', nameEn: 'Rayan presenter', positionAr: 'إعداد وتقديم', positionEn: 'Producer and presenter',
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
 const store={async publicData(origin){reads++;if(origin!=='${SITE}')throw Error('visitor origin');if(mode==='storage-error')throw Error('PRIVATE_STORAGE_DETAIL');if(mode==='invalid-data')return {};return {teamInfo:{},members:current?[current]:[]};}};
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

test('new CMS employees have complete current Arabic and English HTML, stable URLs and shared ProfilePage SEO immediately', async t => {
  const f = await fixture(t);
  for (const locale of ['ar', 'en']) {
    const prefix = locale === 'en' ? '/en' : '', path = `${prefix}/team/${member.id}/`;
    const response = await f.read(path + '?utm_source=radio', { headers: { Cookie: 'private=secret', Authorization: 'Bearer secret', 'User-Agent': 'Googlebot' } });
    assert.equal(response.status, 200);
    assert.doesNotMatch(response.headers.get('X-Robots-Tag'), /noindex/);
    assert.equal(response.headers.get('Permissions-Policy'), 'camera=()');
    assert.equal(response.headers.get('Content-Security-Policy'), "default-src 'self'");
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
    assert.equal(d.querySelector('link[hreflang="ar"]').href, `${SITE}/team/${member.id}/`);
    assert.equal(d.querySelector('link[hreflang="en"]').href, `${SITE}/en/team/${member.id}/`);
    assert.equal(d.querySelector('link[hreflang="x-default"]').href, `${SITE}/team/${member.id}/`);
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
  const changed = { ...member, nameEn: 'Renamed presenter', bio: { ...member.bio, en: 'Updated **biography** from the CMS.' }, updatedAt: '2026-01-03T12:00:00.000Z' };
  await f.change({ member: changed });
  const updated = await documentOf(await f.read(`/en/team/${member.id}/`));
  assert.equal(updated.querySelector('h1').textContent, changed.nameEn); assert.match(updated.querySelector('.staff-profile-bio').textContent, /Updated biography/);
  assert.equal(updated.querySelector('link[rel="canonical"]').href, `${SITE}/en/team/${member.id}/`);
  assert.equal(JSON.parse(updated.querySelector('[data-seo-schema]').textContent)['@graph'][0].dateModified, changed.updatedAt);
});

test('only published active identities resolve and invalid IDs never query staff or static origin', async t => {
  const f = await fixture(t);
  for (const path of ['/team/', '/team/a%2fb/', '/team/%00/', '/team/%ZZ/', '/team/' + 'a'.repeat(81) + '/', '/team/a.b/', '/en/team/../private/']) {
    const response = await f.read(path); assert.equal(response.status, 404, path); assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
  }
  let state = await f.change({}); assert.equal(state.reads, 0); assert.deepEqual(state.observed, []);
  for (const value of [null, { ...member, active: false }, { ...member, deleted: true }]) {
    await f.change({ member: value });
    const response = await f.read(`/team/${member.id}/`); assert.equal(response.status, 404);
    assert.doesNotMatch(await response.text(), /Rayan presenter|PRIVATE_|مقدمة الريان/);
  }
  state = await f.change({}); assert.deepEqual(state.observed, []);
});

test('canonical slash, host and encoding redirects preserve case and campaign query while HEAD and unsupported methods are correct', async t => {
  const f = await fixture(t);
  for (const [path, host] of [[`/team/${member.id}?campaign=radio`, SITE], [`/en/team/${member.id}/?campaign=radio`, 'https://www.rayanfm.net'], ['/team/%50resenter_A-9/?campaign=radio', SITE]]) {
    const response = await f.read(path, {}, host); assert.equal(response.status, 308);
    assert.equal(response.headers.get('Location'), `${SITE}${path.startsWith('/en') ? '/en' : ''}/team/${member.id}/?campaign=radio`);
  }
  const head = await f.read(`/team/${member.id}/`, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(await head.text(), '');
  const unsupported = await f.read(`/team/${member.id}/`, { method: 'POST' }); assert.equal(unsupported.status, 405); assert.equal(unsupported.headers.get('Allow'), 'GET, HEAD');
  assert.match(unsupported.headers.get('X-Robots-Tag'), /noindex/);
  assert.equal((await f.read(`/team/${member.id.toLowerCase()}/`)).status, 404);
});

test('hostile names, biographies, photographs and social URLs remain safe while legacy extras stay absent from the page', async t => {
  const f = await fixture(t), hostile = '</script><script id="injected">alert(1)</script>';
  await f.change({ member: { ...member, nameEn: hostile, image: 'javascript:alert(1)', bio: { ...member.bio, en: '# Biography\n\n<img src=x onerror=alert(1)>\n\n**Safe text**' }, speciality: '<iframe src=x>', programs: [hostile], socialLinks: { instagram: 'https://evil.example/profile', youtube: 'javascript:alert(1)' } } });
  const d = await documentOf(await f.read(`/en/team/${member.id}/`));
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
    await f.change({ mode }); const response = await f.read(`/en/team/${member.id}/`);
    assert.equal(response.status, 503, mode); assert.match(response.headers.get('X-Robots-Tag'), /noindex/); assert.equal(response.headers.get('Retry-After'), '60');
    assert.doesNotMatch(await response.text(), /PRIVATE_|Rayan presenter|Old staff|Old About/);
    assert.equal(await (await f.read(`/en/team/${member.id}/`, { method: 'HEAD' })).text(), '');
  }
});

test('the live public staff snapshot is current, noindex, allowlisted and removes archived employees without a rebuild', async t => {
  const f = await fixture(t);
  let response = await f.read('/staff-snapshot.json');
  assert.equal(response.status, 200); assert.match(response.headers.get('Content-Type'), /application\/json/); assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
  let value = await response.json(); assert.equal(value.members[0].id, member.id); assert.equal(value.members[0].updatedAt, member.updatedAt);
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
  const started = Date.now(), response = await f.read(`/team/${member.id}/`);
  assert.equal(response.status, 503); assert.ok(Date.now() - started < 11000); assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
});
