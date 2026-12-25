import { test } from 'node:test';
import { build as buildBreakingNews } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { JSDOM } from 'jsdom';
const SITE = 'https://rayanfm.net';
const shell = `<!doctype html><html lang="ar"><head><meta charset="utf-8"><title data-seo-prerender>Old programs</title><meta name="description" content="Old metadata"><meta name="robots" content="noindex"><link rel="canonical" href="https://rayanfm.net/old/"><link rel="stylesheet" href="/assets/programs-current.css"><script id="legacy-gtm">window.dataLayer=[];var t=document.createElement('script');t.src='https://www.googletagmanager.com/gtm.js?id=old';</script><script id="legacy-clarity">var c=document.createElement('script');c.src='https://www.clarity.ms/tag/old';</script><script data-analytics-bootstrap>window.gtag=function(){};</script><script src="https://www.googletagmanager.com/gtm.js?id=old"></script><script src="https://www.google-analytics.com/analytics.js"></script><script src="https://www.clarity.ms/tag/old"></script><script type="module" src="/assets/index-current.js"></script></head><body><header id="site-header">Station header</header><main><h1>Stale programs</h1><p>Old site content</p></main><footer id="site-footer">Station footer</footer><noscript><iframe src="https://www.googletagmanager.com/ns.html?id=old"></iframe></noscript></body></html>`;
const item = { id: '00000000-0000-4000-a000-000000000001', slug: 'new-presenter', title: 'Radio presenter', title_ar: 'مقدم برامج', description: '<p>Join the broadcasting team.</p>', description_ar: '<p>انضم إلى فريق البرامج.</p>', responsibilities: '<ul><li>Present radio programs.</li></ul>', responsibilities_ar: '<ul><li>تقديم برامج الإذاعة.</li></ul>', qualifications: '<p>Broadcasting experience.</p>', qualifications_ar: '<p>خبرة في البرامج.</p>', department: 'Programs', opportunity_type: 'employment', employment_type: 'part_time', work_arrangement: 'remote', location: 'As-Suwayda', location_ar: 'السويداء', vacancies: 1, status: 'published', application_deadline: null, language: 'ar', published_at: '2026-01-01T12:00:00.000Z', updated_at: '2026-01-01T12:00:00.000Z', accepting_applications: true };
const breakingNewsModule = (await buildBreakingNews({ entryPoints: ['server/cms/breaking-news-public.mjs'], bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], target: 'es2022', logLevel: 'silent' })).outputFiles[0].text;

async function fixture(t) {
    const names = ['public.mjs', 'store.mjs', 'validation.mjs', 'api.mjs', 'jobs.mjs'];
    const modules = names.map(name => ({ type: 'ESModule', path: '/virtual/server/cms/hr/' + name, contents: readFileSync(new URL('../../../server/cms/hr/' + name, import.meta.url), 'utf8') }));
    modules.push({ type: 'ESModule', path: '/virtual/server/cms/errors.mjs', contents: readFileSync(new URL('../../../server/cms/errors.mjs', import.meta.url), 'utf8') });
    modules.push({ type: 'ESModule', path: '/virtual/shared/hr-delivery.mjs', contents: readFileSync(new URL('../../../shared/hr-delivery.mjs', import.meta.url), 'utf8') });
    modules.push({ type: 'ESModule', path: '/virtual/shared/content-discovery.mjs', contents: readFileSync(new URL('../../../shared/content-discovery.mjs', import.meta.url), 'utf8') });
    modules.push({ type: 'ESModule', path: '/virtual/shared/news-discovery.mjs', contents: readFileSync(new URL('../../../shared/news-discovery.mjs', import.meta.url), 'utf8') });
    modules.push({ type: 'ESModule', path: '/virtual/shared/page-navigation.mjs', contents: readFileSync(new URL('../../../shared/page-navigation.mjs', import.meta.url), 'utf8') });
    modules.push({ type: 'ESModule', path: '/virtual/server/cms/breaking-news-public.mjs', contents: breakingNewsModule });
  const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ compatibilityDate: '2026-11-20', modulesRoot: '/virtual', modules: [{ type: 'ESModule', path: '/virtual/entry.mjs', contents: `
import {renderCareersPublic} from './server/cms/hr/public.mjs';
let items=[],mode='',observed=[],publicModified=null,settings={privacy_policy_version:'2026-v1',privacy_notice_ar:'خصوصية الطلبات',privacy_notice_en:'Private recruitment notice.',retention_months:12,accepting_applications:true};
const now=Date.parse('2026-01-02T12:00:00Z');
export default{async fetch(request){const url=new URL(request.url);if(url.pathname==='/__fixture'){const action=await request.json();if(action.items!==undefined)items=action.items;if(action.mode!==undefined)mode=action.mode;if(action.publicModified!==undefined)publicModified=action.publicModified;if(action.settings)settings={...settings,...action.settings};return Response.json({observed});}const store={async publicUpdatedAt(){if(mode==='storage-error')throw Error('private storage diagnostics');return publicModified;},async publicList(){if(mode==='storage-error')throw Error('private storage diagnostics');return items.filter(item=>item.status==='published'&&(!item.application_deadline||Date.parse(item.application_deadline)>now));},async publicGet(slug){if(mode==='storage-error')throw Error('private storage diagnostics');return items.find(item=>item.slug===slug&&['published','closed'].includes(item.status))||null;},async settings(){return settings;}};return renderCareersPublic(request,{HR_FILES:{},HR_TURNSTILE_SECRET:'private',HR_TURNSTILE_SITE_KEY:'site-key',CMS_CSRF_SECRET:'private-rate-secret'},{store,now:()=>now,fetcher:async incoming=>{observed.push({url:incoming.url,method:incoming.method,headers:[...incoming.headers],redirect:incoming.redirect});if(mode==='origin-error')throw Error('private origin diagnostics');if(mode==='body-stall')return new Response(new ReadableStream({start(){}}),{headers:{'Content-Type':'text/html'}});if(mode==='redirect')return new Response(null,{status:302,headers:{Location:'https://attacker.example'}});if(mode==='invalid-shell')return new Response('<html><head></head><body><main>broken</main></body></html>',{headers:{'Content-Type':'text/html'}});return new Response(${JSON.stringify(shell)},{headers:{'Content-Type':'text/html; charset=utf-8'}});}});}};
` }, ...modules] }] }));
    t.after(() => mf.dispose());
    return { async change(action) { const r = await mf.dispatchFetch(SITE + '/__fixture', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) }); assert.equal(r.status, 200); return r.json(); }, read: (path, options = {}, host = SITE) => mf.dispatchFetch(host + path, { redirect: 'manual', ...options }) };
}
const dom = async (response) => new JSDOM(await response.text()).window.document;
test('newly published opportunities immediately have localized crawlable HTML and enter a live sitemap without a build', async (t) => {
    const f = await fixture(t);
    assert.equal((await f.read('/careers/new-presenter/')).status, 404);
    await f.change({ items: [item] });
    for (const locale of ['ar', 'en']) {
        const path = (locale === 'en' ? '/en' : '') + '/careers/new-presenter/';
        const r = await f.read(path);
        assert.equal(r.status, 200);
        assert.doesNotMatch(r.headers.get('X-Robots-Tag'), /noindex/);
        const d = await dom(r);
        assert.equal(d.documentElement.lang, locale);
        assert.equal(d.querySelector('link[type="application/rss+xml"]').href, SITE + '/content-updates.xml' + (locale === 'en' ? '?lang=en' : ''));
        assert.equal(d.documentElement.dir, locale === 'ar' ? 'rtl' : 'ltr');
        assert.equal(d.querySelector('h1').textContent, locale === 'ar' ? item.title_ar : item.title);
        assert.ok(d.querySelector('main').textContent.includes(locale === 'ar' ? 'انضم إلى فريق البرامج.' : 'Join the broadcasting team.'));
        assert.equal(d.querySelector('link[rel="canonical"]').href, SITE + path);
        assert.equal(d.querySelector('.hr-cta').getAttribute('href'), path + 'apply/');
        assert.equal(d.querySelectorAll('title').length, 1);
        assert.equal(d.querySelectorAll('link[rel="canonical"]').length, 1);
        assert.ok(d.querySelector('#site-header'));
        assert.ok(d.querySelector('#site-footer'));
        assert.ok(d.querySelector('script[src="/assets/index-current.js"]'));
        assert.ok(d.querySelector('link[href="/assets/programs-current.css"]'));
        const graph = JSON.parse(d.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
        const station = graph.find(node => node['@type'] === 'RadioStation');
        for (const channel of ['https://www.linkedin.com/company/rayanfm/posts/', 'https://t.me/RayanFM902']) assert.ok(station.sameAs.includes(channel));
    }
    for (const prefix of ['', '/en']) {
        const directory = await dom(await f.read(prefix + '/careers/'));
        assert.deepEqual([...directory.querySelectorAll('.page-navigation a')].map(a => a.getAttribute('href')), [
            prefix + '/privacy-policy/', prefix + '/terms-of-service/',
        ]);
    }
    const xml = await (await f.read('/careers-sitemap.xml')).text();
    const sitemap = new JSDOM(xml, { contentType: 'application/xml' }).window.document;
    assert.equal(sitemap.querySelectorAll('url').length, 4);
    assert.ok(xml.includes(SITE + '/careers/new-presenter/'));
    assert.ok(xml.includes(SITE + '/en/careers/new-presenter/'));
    assert.ok(xml.includes(item.updated_at));
});
test('drafts and archives stay unavailable, while closed and expired opportunities remove apply links and indexing', async (t) => { const f = await fixture(t); for (const status of ['draft', 'archived']) {
    await f.change({ items: [{ ...item, status }] });
    assert.equal((await f.read('/careers/new-presenter/')).status, 404);
    assert.doesNotMatch(await (await f.read('/careers-sitemap.xml')).text(), /new-presenter/);
} for (const closed of [{ ...item, status: 'closed' }, { ...item, application_deadline: '2026-01-01T13:00:00Z' }]) {
    await f.change({ items: [closed] });
    const r = await f.read('/careers/new-presenter/');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
    const d = await dom(r);
    assert.equal(d.querySelector('.hr-cta'), null);
    assert.doesNotMatch(await (await f.read('/careers-sitemap.xml')).text(), /new-presenter/);
} });
test('Careers archive sitemap freshness remains at the real public change when the newest opportunity is removed or expires', async t => {
    const f = await fixture(t);
    const older = { ...item, id: '00000000-0000-4000-a000-000000000002', slug: 'older-position', updated_at: '2025-12-30T12:00:00.000Z' };
    for (const snapshot of [
        { items: [older, item], publicModified: item.updated_at, count: 6 },
        { items: [older, { ...item, status: 'closed', updated_at: '2026-01-02T10:00:00.000Z' }], publicModified: '2026-01-02T10:00:00.000Z', count: 4 },
        { items: [older, { ...item, status: 'archived', updated_at: '2026-01-02T10:30:00.000Z' }], publicModified: '2026-01-02T10:30:00.000Z', count: 4 },
        { items: [{ ...older, application_deadline: '2026-01-02T11:00:00.000Z' }], publicModified: '2026-01-02T11:00:00.000Z', count: 2 },
    ]) {
        await f.change(snapshot);
        const response = await f.read('/careers-sitemap.xml');
        assert.equal(response.status, 200);
        const xml = await response.text();
        const document = new JSDOM(xml, { contentType: 'application/xml' }).window.document;
        const entries = [...document.querySelectorAll('url')];
        assert.equal(entries.length, snapshot.count);
        for (const locale of ['ar', 'en']) {
            const href = SITE + (locale === 'en' ? '/en' : '') + '/careers/';
            const archive = entries.find(entry => entry.querySelector('loc').textContent === href);
            assert.equal(archive.querySelector('lastmod').textContent, snapshot.publicModified);
            assert.equal(archive.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link').length, 3);
        }
        assert.equal(await (await f.read('/careers-sitemap.xml')).text(), xml);
    }
});
test('private application and confirmation documents strip old and new tracking bootstraps and enforce a restrictive noindex policy', async (t) => { const f = await fixture(t); await f.change({ items: [item] }); for (const path of ['/careers/new-presenter/apply/', '/en/careers/new-presenter/apply/', '/careers/success/', '/en/careers/success/']) {
    const r = await f.read(path + '?email=private-candidate%40example.com', { headers: { Cookie: 'private-session=secret', Authorization: 'Bearer private' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
    assert.equal(r.headers.get('Referrer-Policy'), 'no-referrer');
    assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
    const csp = r.headers.get('Content-Security-Policy');
    assert.ok(csp.includes('https://challenges.cloudflare.com'));
    assert.ok(csp.includes("form-action 'self'"));
    assert.doesNotMatch(csp, /googletagmanager|google-analytics|clarity\.ms/);
    const d = await dom(r);
    assert.match(d.head.querySelector('script').textContent, /__RAYAN_HR_PRIVATE__=true/);
    assert.equal(d.querySelector('#legacy-gtm'), null);
    assert.equal(d.querySelector('#legacy-clarity'), null);
    assert.equal(d.querySelector('[data-analytics-bootstrap]'), null);
    assert.equal(d.querySelector('script[src*="googletagmanager"],script[src*="google-analytics"],script[src*="clarity.ms"],iframe[src*="googletagmanager"]'), null);
    assert.doesNotMatch(d.documentElement.innerHTML, /private-candidate|private-session|Bearer private/);
    assert.ok(d.querySelector('script[src="/assets/index-current.js"]'));
    assert.ok(d.querySelector('link[href="/assets/programs-current.css"]'));
    assert.equal(d.querySelector('link[rel="canonical"]').href, SITE + path);
} const { observed } = await f.change({}); assert.ok(observed.every(request => !request.url.includes('?') && !JSON.stringify(request.headers).includes('private') && request.redirect === 'manual')); });
test('CMS text and HTML cannot inject executable markup or close a JSON-LD script', async (t) => { const f = await fixture(t); const payload = { ...item, title: '</script><img id="injected" src=x onerror=alert(1)>', title_ar: '</script><img id="injected" src=x onerror=alert(1)>', description: '<p onclick="evil()">Description</p><script id="bad-script">evil()</script><a href="javascript:evil()">link</a>' }; await f.change({ items: [payload] }); const d = await dom(await f.read('/en/careers/new-presenter/')); assert.equal(d.querySelector('#injected'), null); assert.equal(d.querySelector('#bad-script'), null); assert.equal(d.querySelector('[onclick],[onerror],[href^="javascript:"]'), null); assert.equal(d.querySelectorAll('script[type="application/ld+json"]').length, 1); const schema = JSON.parse(d.querySelector('script[type="application/ld+json"]').textContent); assert.ok(schema['@graph'].some(node => String(node.name).includes(payload.title))); });
test('failures, canonical redirects, missing pages and HEAD responses use truthful statuses', async (t) => { const f = await fixture(t); await f.change({ items: [item] }); for (const mode of ['storage-error', 'origin-error', 'redirect', 'invalid-shell']) {
    await f.change({ mode });
    const r = await f.read('/careers/');
    assert.equal(r.status, 503, mode);
    assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
    assert.equal(r.headers.get('Retry-After'), '60');
    assert.doesNotMatch(await r.text(), /private.*diagnostics/);
} await f.change({ mode: '' }); const redirect = await f.read('/careers/new-presenter?campaign=radio'); assert.equal(redirect.status, 301); assert.equal(redirect.headers.get('Location'), SITE + '/careers/new-presenter/?campaign=radio'); const head = await f.read('/careers/new-presenter/', { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(await head.text(), ''); assert.equal((await f.read('/careers/missing/')).status, 404); assert.equal((await f.read('/careers/new-presenter/', {}, 'https://admin.rayanfm.net')).status, 404); });

test('global intake readiness hides Apply links and successful receipts remain readable during a storage outage', async t => {
    const f = await fixture(t);
    await f.change({ items: [item], settings: { accepting_applications: false } });
    const paused = await dom(await f.read('/careers/new-presenter/'));
    assert.equal(paused.querySelector('.hr-cta'), null);
    await f.change({ mode: 'storage-error' });
    const receipt = await f.read('/careers/success/');
    assert.equal(receipt.status, 200);
    assert.match(receipt.headers.get('X-Robots-Tag'), /noindex/);
    assert.ok((await dom(receipt)).querySelector('h1').textContent);
});


test('a stalled static-origin body returns a retryable noindex failure within its eight-second deadline', async t => {
 const f=await fixture(t);await f.change({items:[item],mode:'body-stall'});const started=Date.now();const response=await f.read('/careers/');assert.equal(response.status,503);assert.match(response.headers.get('X-Robots-Tag'),/noindex/);assert.equal(response.headers.get('Retry-After'),'60');assert.ok(Date.now()-started<10000);
});
