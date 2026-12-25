import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { withPublicBreakingNews } from '../../../server/cms/breaking-news-public.mjs';
import { BREAKING_NEWS_CLIENT } from '../../../server/cms/breaking-news-client.mjs';
import { renderContentPublic } from '../../../server/cms/content-public.mjs';
import { renderProgramsPublic } from '../../../server/cms/programs-public.mjs';
import { renderStaffPublic } from '../../../server/cms/staff-public.mjs';
import { renderCareersPublic } from '../../../server/cms/hr/public.mjs';
import { renderPublishingPublic } from '../../../server/cms/publishing-public.mjs';

const row = { announcement_ar: 'خبر [مهم](https://example.org/) <img src=x onerror=attack()>', announcement_en: 'Read https://example.org/latest?one=1&two=2.', announcement_enabled: 1, live_now: 1, expires_at: Date.now() + 3600000 };
const env = { CMS_DB: { prepare: () => ({ async first() { return row; } }) } };
const source = '<!doctype html><html><head><title>Public page</title></head><body><header>Station</header><main><h1>Content</h1></main></body></html>';
const htmlResponse = (html = source, headers = {}) => new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } });

test('public HTML receives one safe localized initial banner and exact fixed client, including repeated decoration', async () => {
  for (const path of ['/', '/en/about/', '/programs/show/', '/en/team/person/', '/careers/presenter/apply/', '/en/careers/success/', '/news/missing/?lang=en']) {
    const request = new Request('https://rayanfm.net' + path);
    const first = await withPublicBreakingNews(request, env, htmlResponse());
    const response = await withPublicBreakingNews(request, env, first);
    const document = new JSDOM(await response.text()).window.document;
    const english = path.startsWith('/en/') || path.includes('lang=en');
    assert.equal(document.querySelectorAll('[data-breaking-news-root]').length, 1);
    assert.equal(document.querySelectorAll('.newsroom-banner').length, 1);
    assert.equal(document.querySelector('.newsroom-banner').dir, english ? 'ltr' : 'rtl');
    assert.equal(document.querySelector('.newsroom-banner').getAttribute('aria-label'), english ? 'Breaking News' : 'الأخبار العاجلة');
    assert.equal(document.querySelectorAll('.newsroom-banner-copy a').length, 1);
    assert.equal(document.querySelector('.newsroom-banner-copy img'), null);
    assert.equal(document.querySelectorAll('[data-breaking-news-client]').length, 1);
    assert.equal(document.querySelector('[data-breaking-news-client]').textContent, BREAKING_NEWS_CLIENT);
    assert.equal(document.querySelectorAll('[data-breaking-news-styles]').length, 1);
  }
});

test('strict response and meta CSP directives permit only the trusted banner nonce without loosening other policy', async () => {
  const policy = "default-src 'none'; script-src 'self'; script-src-elem 'self'; style-src 'self'; style-src-elem 'self'; script-src-attr 'none'; style-src-attr 'none'; connect-src 'self'; frame-ancestors 'none'";
  const request = new Request('https://rayanfm.net/');
  const response = await withPublicBreakingNews(request, env, htmlResponse(source.replace('<title>', `<meta http-equiv="Content-Security-Policy" content="${policy}"><title>`), { 'Content-Security-Policy': policy }));
  const document = new JSDOM(await response.text()).window.document;
  const nonce = document.querySelector('[data-breaking-news-client]').nonce;
  assert.ok(nonce);
  assert.equal(document.querySelector('[data-breaking-news-styles]').nonce, nonce);
  for (const csp of [response.headers.get('Content-Security-Policy'), document.querySelector('meta[http-equiv]').content]) {
    for (const directive of ['script-src', 'script-src-elem', 'style-src', 'style-src-elem']) assert.ok(csp.includes(`${directive} 'self' 'nonce-${nonce}'`));
    for (const directive of ["default-src 'none'", "script-src-attr 'none'", "style-src-attr 'none'", "connect-src 'self'", "frame-ancestors 'none'"]) assert.ok(csp.includes(directive));
    assert.ok(!csp.includes('unsafe-inline'));
  }
});

test('legacy inline CSP allowances remain effective for the existing recruitment shell', async () => {
  for (const policy of ["default-src 'self' 'unsafe-inline'", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; script-src-elem 'unsafe-inline'; style-src-elem 'unsafe-inline'"]) {
    const response = await withPublicBreakingNews(new Request('https://rayanfm.net/careers/presenter/apply/'), env, htmlResponse(source, { 'Content-Security-Policy': policy }));
    assert.equal(response.headers.get('Content-Security-Policy'), policy);
  }
});

test('all CMS renderers retain one current banner on their public error pages', async () => {
  const unavailable = { publicChairman: async () => { throw Error('private'); }, data: async () => { throw Error('private'); }, publicData: async () => { throw Error('private'); }, publicList: async () => { throw Error('private'); }, settings: async () => ({}) };
  const pages = [
    ['/about/', request => renderContentPublic(request, env, unavailable, { HTMLRewriterClass: null })],
    ['/programs/', request => renderProgramsPublic(request, env, unavailable)],
    ['/en/team/', request => renderStaffPublic(request, env, unavailable)],
    ['/careers/', request => renderCareersPublic(request, env, { store: unavailable })],
    ['/news/', request => renderPublishingPublic(request, env, unavailable)],
  ];
  for (const [path, render] of pages) {
    const response = await render(new Request('https://rayanfm.net' + path));
    assert.equal(response.status, 503, path);
    const document = new JSDOM(await response.text()).window.document;
    assert.equal(document.querySelectorAll('.newsroom-banner').length, 1, path);
    assert.equal(document.querySelectorAll('[data-breaking-news-client]').length, 1, path);
    assert.ok(!document.body.textContent.includes('private'));
  }
});

test('expired initial state hides text and LIVE NOW while XML, JSON, HEAD and redirects remain unchanged', async () => {
  const expiredEnv = { CMS_DB: { prepare: () => ({ async first() { return { ...row, expires_at: Date.now() - 1 }; } }) } };
  const response = await withPublicBreakingNews(new Request('https://rayanfm.net/'), expiredEnv, htmlResponse());
  const document = new JSDOM(await response.text()).window.document;
  assert.equal(document.querySelector('.newsroom-banner'), null);
  assert.equal(document.querySelector('.newsroom-banner-live'), null);
  for (const original of [new Response('xml', { headers: { 'Content-Type': 'application/xml' } }), new Response('{}', { headers: { 'Content-Type': 'application/json' } }), new Response(null, { status: 308, headers: { Location: '/' } })]) {
    assert.equal(await withPublicBreakingNews(new Request('https://rayanfm.net/'), env, original), original);
  }
  const head = htmlResponse();
  assert.equal(await withPublicBreakingNews(new Request('https://rayanfm.net/', { method: 'HEAD' }), env, head), head);
});
