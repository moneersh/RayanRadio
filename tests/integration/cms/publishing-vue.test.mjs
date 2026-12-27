import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { JSDOM } from 'jsdom';

const shell = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="rayan-news-renderer" content="vue"><title data-seo-prerender>Programs</title><meta name="description" content="Old programs"><meta name="robots" content="noindex"><link rel="canonical" href="https://rayanfm.net/programs/"><script data-seo-prerender type="application/ld+json">{"name":"Old programs"}</script><link rel="stylesheet" href="/assets/index-fixed.css"><script type="module" src="/assets/index-fixed.js"></script><script id="analytics">window.stationAnalytics=true</script></head><body><div id="app"><div class="app-shell"><div class="app-content"><header id="site-header">Main site header</header><main class="min-h-screen"><h1>Old programs snapshot</h1></main><footer id="site-footer">Main site footer</footer></div><section class="radio-player" id="main-radio-player">Shared Vue player</section></div></div></body></html>`;
const post = { id: 'one', slug: 'station-story', title: 'أخبار الإذاعة', summary: 'خبر منشور للمجتمع', body: '**محتوى منشور**\n\n<script>privateAttack()</script>', author: 'الريان', sourceLanguage: 'ar', imageUrl: '', publishedAt: '2026-12-11T12:00:00.000Z', updatedAt: '2026-12-12T12:00:00.000Z', translation: { language: 'en', status: 'current', title: 'Current station story', summary: 'Published community news', body: '**Current story**\n\n<script>privateAttack()</script>', author: 'Rayan FM' } };
const entry = (await build({ stdin: { contents: `
import { renderPublishingVue } from './server/cms/publishing-vue.mjs';
import { CmsError } from './server/cms/errors.mjs';
let mode = '', observed = [];
const post = ${JSON.stringify(post)};
const shell = ${JSON.stringify(shell)};
const center = {
 async publicList() { if(mode === 'storage-error')throw Error('PRIVATE_STORAGE_DIAGNOSTIC');return {posts:[post],total:1,nextOffset:null}; },
 async publicGet(_env,slug) { if(slug === 'expired')throw new CmsError('publishing_expired',410);if(slug !== post.slug)throw new CmsError('publishing_not_found',404);return post; }
};
export default {async fetch(request) {
 const url = new URL(request.url);
 if(url.pathname === '/__mode') { mode = url.searchParams.get('value') || '';observed=[];return Response.json({mode}); }
 if(url.pathname === '/__observed')return Response.json(observed);
 return renderPublishingVue(request,{},center,{fetcher:async incoming => {
  observed.push({url:incoming.url,method:incoming.method,credentials:incoming.credentials,redirect:incoming.redirect,headers:[...incoming.headers]});
  if(mode === 'origin-error')throw Error('PRIVATE_ORIGIN_DIAGNOSTIC');
  if(mode === 'origin-redirect')return new Response(null,{status:302,headers:{Location:'https://private.example/'}});
  if(mode === 'origin-large')return new Response('private',{headers:{'Content-Type':'text/html','Content-Length':'3000000'}});
  let html = mode === 'invalid-shell' ? shell.replace('id="app"','id="wrong-app"') : shell;
  if(mode === 'duplicate-main')html=html.replace('</main>','</main><main>duplicate</main>');
  if(mode === 'old-frontend')html=html.replace('<meta name="rayan-news-renderer" content="vue">','');
  return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Permissions-Policy':'camera=()'}});
 }});
}};`, resolveDir: process.cwd(), sourcefile: 'news-vue-fixture.mjs' }, bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], target: 'es2022', logLevel: 'silent' })).outputFiles[0].text;

async function fixture(t) {
 const runtime = new Miniflare(convertV4MiniflareOptions({ workers: [{ compatibilityDate: '2026-11-20', modulesRoot: '/virtual', modules: [{type:'ESModule',path:'/virtual/entry.mjs',contents:entry}] }] }));
 t.after(()=>runtime.dispose());
 return { read:(path,init,origin='https://rayanfm.net')=>runtime.dispatchFetch(origin+path,init), mode:async value=>runtime.dispatchFetch('https://rayanfm.net/__mode?value='+value), observed:async()=> (await runtime.dispatchFetch('https://rayanfm.net/__observed')).json() };
}
const documentOf = async response => new JSDOM(await response.text()).window.document;

test('News direct loads retain current content and metadata inside the shared Vue shell with one player',async t=>{
 const f=await fixture(t);
 for(const path of ['/news/','/news/?lang=en','/news/station-story/','/news/station-story/?lang=en']) {
  const response=await f.read(path,{headers:{Cookie:'private-cookie',Authorization:'Bearer private-token'}});
  assert.equal(response.status,200);
  const document=await documentOf(response),english=path.includes('lang=en');
  assert.equal(document.documentElement.lang,english?'en':'ar');
  assert.equal(document.documentElement.dir,english?'ltr':'rtl');
  assert.equal(document.querySelectorAll('#app').length,1);
  assert.equal(document.querySelectorAll('#app main').length,1);
  assert.equal(document.querySelectorAll('.radio-player').length,1);
  assert.equal(document.querySelector('#site-header').textContent,'Main site header');
  assert.equal(document.querySelector('#site-footer').textContent,'Main site footer');
  assert.equal(document.querySelector('#news-radio-player'),null);
  assert.equal(document.querySelector('[data-news-radio-client]'),null);
  assert.equal(document.querySelector('script[type="module"]').getAttribute('src'),'/assets/index-fixed.js');
  assert.ok(document.querySelector('#analytics'));
  assert.equal(document.querySelectorAll('title').length,1);
  assert.equal(document.querySelectorAll('link[rel="canonical"]').length,1);
  assert.equal(document.querySelectorAll('script[type="application/ld+json"]').length,1);
  assert.ok(document.querySelector('title').hasAttribute('data-seo-prerender'));
  assert.ok(document.querySelector('link[rel="canonical"]').hasAttribute('data-seo-prerender'));
  assert.ok(document.querySelector('script[type="application/ld+json"]').hasAttribute('data-seo-prerender'));
  assert.equal(document.querySelector('link[rel="canonical"]').href,'https://rayanfm.net'+path);
  if (path.startsWith('/news/?') || path === '/news/') {
   assert.equal(document.querySelector('.page-navigation a').getAttribute('href'),english?'/en/contact/':'/contact/');
   assert.equal(document.querySelector('.station-hero .station-dial-frequency').textContent,'90.2FM');
   assert.equal(document.querySelector('.station-hero-action').getAttribute('href'),'#news-latest-title');
  }
  assert.ok(!document.body.textContent.includes('Old programs snapshot'));
  assert.equal(document.querySelector('#main-content script'),null);
  assert.ok(!response.headers.get('Content-Security-Policy'),'Old News inline-only policy must not block the app bundle');
  assert.equal(response.headers.get('Permissions-Policy'),'camera=()');
  assert.match(response.headers.get('X-Robots-Tag'),/^index/);
 }
 const observed=await f.observed();
 assert.equal(observed.length,4);
 for(const item of observed) {
  assert.ok(['https://rayanfm.net/programs/','https://rayanfm.net/en/programs/'].includes(item.url));
  assert.equal(item.method,'GET');assert.equal(item.redirect,'manual');
  assert.deepEqual(item.headers,[['accept','text/html']]);
 }
});

test('404,410,503 and HEAD retain truthful status while using the same app shell',async t=>{
 const f=await fixture(t);
 for(const [path,status]of[['/news/missing/?lang=en',404],['/news/expired/',410]]) {
  const response=await f.read(path);assert.equal(response.status,status);
  const document=await documentOf(response);assert.ok(document.querySelector('#site-header'));assert.ok(document.querySelector('.radio-player'));assert.match(response.headers.get('X-Robots-Tag'),/noindex/);
  const head=await f.read(path,{method:'HEAD'});assert.equal(head.status,status);assert.equal(await head.text(),'');
 }
 await f.mode('storage-error');const unavailable=await f.read('/news/?lang=en');assert.equal(unavailable.status,503);assert.equal(unavailable.headers.get('Retry-After'),'60');const text=await unavailable.text();assert.ok(text.includes('News temporarily unavailable'));assert.ok(!text.includes('PRIVATE_STORAGE_DIAGNOSTIC'));
});

test('RSS,sitemaps and canonical redirects keep the existing public feed behavior without fetching an app shell',async t=>{
 const f=await fixture(t);
 for(const path of ['/news/rss.xml?lang=en','/news/sitemap.xml','/news/sitemap-1.xml']) {const response=await f.read(path);assert.equal(response.status,200);assert.match(response.headers.get('Content-Type'),/xml/);assert.ok(!(await response.text()).includes('id="app"'));}
 const redirect=await f.read('/news?lang=en',{redirect:'manual'});assert.equal(redirect.status,308);assert.equal(redirect.headers.get('Location'),'https://rayanfm.net/news/?lang=en');assert.deepEqual(await f.observed(),[]);
});

test('unsupported methods preserve 405 and Allow without depending on the app shell',async t=>{
 const f=await fixture(t);await f.mode('origin-error');const response=await f.read('/news/',{method:'POST'});assert.equal(response.status,405);assert.equal(response.headers.get('Allow'),'GET, HEAD');await response.text();assert.deepEqual(await f.observed(),[]);
});

test('CMS can deploy before the News frontend without mounting missing Vue routes',async t=>{
 const f=await fixture(t);await f.mode('old-frontend');const response=await f.read('/news/?lang=en');assert.equal(response.status,200);const document=await documentOf(response);assert.ok(document.querySelector('#news-radio-player'));assert.ok(document.querySelector('[data-news-radio-client]'));assert.equal(document.querySelector('#app'),null);assert.ok(response.headers.get('Content-Security-Policy').includes("script-src 'nonce-"));
 assert.ok(readFileSync(new URL('../../../index.html',import.meta.url),'utf8').includes('<meta name="rayan-news-renderer" content="vue" />'));
});

test('CMS previews keep a working noindex page without loading the public app assets on the wrong host',async t=>{
 const f=await fixture(t);const response=await f.read('/news/?lang=en',{},'https://admin.rayanfm.net');assert.equal(response.status,200);assert.match(response.headers.get('X-Robots-Tag'),/noindex/);const document=await documentOf(response);assert.ok(document.querySelector('#news-radio-player'));assert.equal(document.querySelector('script[type="module"]'),null);assert.deepEqual(await f.observed(),[]);
});

test('an invalid,redirected,oversized or unavailable shell fails without exposing internal errors',async t=>{
 const f=await fixture(t);for(const mode of ['invalid-shell','duplicate-main','origin-redirect','origin-large','origin-error']){await f.mode(mode);const response=await f.read('/news/?lang=en');assert.equal(response.status,503,mode);const text=await response.text();assert.ok(text.includes('News temporarily unavailable'));assert.ok(!text.includes('PRIVATE_'));assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal(response.headers.get('Retry-After'),'60');}
});
