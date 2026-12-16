import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setImmediate as nextTick } from 'node:timers/promises';
import { createServer } from 'vite';
import { newsApiDev } from '../../../config/news-api-dev.mjs';

const { URL, Response, Request, Headers, fetch } = globalThis;

const root = fileURLToPath(new URL('../../../', import.meta.url));
const archiveUrl = '/api/news?page=1&lang=en';
const publication = (index = 0) => ({
  id: `public-${index}`, slug: `station-story-${index}`, title: `أخبار الريان ${index}`,
  summary: 'الملخص المنشور', body: 'المحتوى المنشور.', author: 'فريق الريان', imageUrl: '',
  sourceLanguage: 'ar', publishedAt: '2026-12-15T12:00:00.000Z', updatedAt: null,
  translation: { status: 'current', language: 'en', title: `Published story ${index}`,
    summary: 'A published summary.', body: 'Published article body.', author: 'Rayan FM' },
});

function harness(loadModule, options = {}) {
  let middleware;
  newsApiDev(options).configureServer({
    middlewares: { use(handler) { middleware = handler; } }, ssrLoadModule: loadModule,
  });
  return (url, method = 'GET') => {
    const request = Object.assign(new EventEmitter(), {
      url, method, aborted: false, headers: { host: 'localhost:3000' }, socket: {},
    });
    const response = Object.assign(new EventEmitter(), { destroyed: false, writableEnded: false });
    let finish;
    const completed = new Promise(resolve => { finish = resolve; });
    response.writeHead = (status, headers) => { response.status = status; response.headers = headers; };
    response.end = value => {
      response.body = value ? JSON.parse(String(value)) : null;
      response.writableEnded = true;
      response.emit('close');
      finish();
    };
    let next = 0;
    if (middleware) middleware(request, response, () => { next++; });
    else next++;
    return { request, response, completed, next };
  };
}

test('local News middleware owns only the News JSON namespace and respects explicit backend overrides', async () => {
  let loads = 0;
  const fetcher = async () => { throw new Error('Unexpected real request'); };
  const invoke = harness(async id => {
    loads++;
    assert.equal(id, '/server/cms/publishing-dev.mjs');
    return { readDevelopmentNews: async (request, options) => {
      assert.equal(request.url, `http://localhost:3000${archiveUrl}`);
      assert.equal(options.apiOrigin, 'https://cms.example');
      assert.equal(options.siteOrigin, 'https://rayanfm.net');
      assert.equal(options.fetcher, fetcher);
      return Response.json({ posts: [], page: 1, total: 0, nextPage: null }, { headers: { 'Cache-Control': 'no-store' } });
    } };
  }, { apiOrigin: 'https://cms.example', siteOrigin: 'https://rayanfm.net', fetcher });
  for (const url of ['/news/', '/news/rss.xml', '/api/newsletter', '/api/admin/publishing', '/api/radio/status']) {
    assert.equal(invoke(url).next, 1, url);
  }
  assert.equal(loads, 0);
  const disabled = harness(async () => { throw new Error('Disabled handler loaded'); }, { enabled: false });
  assert.equal(disabled(archiveUrl).next, 1);
  assert.equal(disabled('/api/news/station-story-0?lang=en').next, 1);
  const result = invoke(archiveUrl);
  await result.completed;
  assert.equal(result.response.status, 200);
  assert.equal(new Headers(result.response.headers).get('Cache-Control'), 'no-store');
  assert.deepEqual(result.response.body, { posts: [], page: 1, total: 0, nextPage: null });
  assert.equal(loads, 1);
  assert.equal(result.request.listenerCount('aborted'), 0);
  assert.equal(result.response.listenerCount('close'), 0);
});

test('local News module failures remain safe JSON instead of exposing Vite or provider diagnostics', async () => {
  const invoke = harness(async () => { throw new Error('PRIVATE_MODULE_PATH_AND_TOKEN'); });
  const result = invoke(archiveUrl);
  await result.completed;
  assert.equal(result.response.status, 503);
  assert.deepEqual(result.response.body, { error: 'news_unavailable' });
  assert.equal(new Headers(result.response.headers).get('Cache-Control'), 'no-store');
  assert.equal(JSON.stringify(result.response.body).includes('PRIVATE_MODULE'), false);
});

test('disconnecting a local News request cancels upstream work and ignores a late response', async () => {
  let started;
  const pending = new Promise(resolve => { started = resolve; });
  let upstreamSignal, finish;
  const invoke = harness(async () => ({ readDevelopmentNews: request => {
    upstreamSignal = request.signal;
    started();
    return new Promise(resolve => { finish = resolve; });
  } }));
  const result = invoke(archiveUrl);
  await pending;
  result.response.destroyed = true;
  result.response.emit('close');
  await nextTick();
  assert.equal(upstreamSignal.aborted, true);
  finish(Response.json({ posts: [], page: 1, total: 0, nextPage: null }));
  await nextTick();
  assert.equal(result.response.body, undefined);
  assert.equal(result.request.listenerCount('aborted'), 0);
  assert.equal(result.response.listenerCount('close'), 0);
});

async function httpFixture(t, fetcher) {
  const directory = mkdtempSync(path.join(tmpdir(), 'rayan-news-api-dev-'));
  const vite = await createServer({
    root, envDir: directory, configFile: false, appType: 'custom', logLevel: 'silent',
    plugins: [newsApiDev({ fetcher })], server: { middlewareMode: true, hmr: false },
  });
  vite.middlewares.use((_request, response) => { response.statusCode = 418; response.end('proxy fallback'); });
  const http = createHttpServer(vite.middlewares);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const origin = `http://127.0.0.1:${http.address().port}`;
  t.after(async () => {
    http.closeAllConnections();
    await new Promise(resolve => http.close(resolve));
    await vite.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { read: (url, options = {}) => fetch(origin + url, options), origin };
}

test('real Vite News reads use the local handler with fresh public data, translations, safe errors and no credentials', async t => {
  const calls = [];
  let current = publication();
  const provider = async (input, options) => {
    const request = input instanceof Request ? input : new Request(input, options);
    const url = new URL(request.url);
    calls.push(request);
    assert.equal(url.origin, 'https://admin.rayanfm.net');
    if (url.pathname === '/api/public/publications') return Response.json({ posts: [current], total: 1, nextOffset: null });
    if (url.pathname === '/api/public/publications/station-story-0') return Response.json(current);
    if (url.pathname === '/api/public/publications/expired') return Response.json({ error: 'publishing_expired' }, { status: 410 });
    if (url.pathname === '/api/public/publications/unavailable') return Response.json({ error: 'PRIVATE_PROVIDER_DIAGNOSTIC' }, { status: 500 });
    return Response.json({ error: 'publishing_not_found' }, { status: 404 });
  };
  const server = await httpFixture(t, provider);
  const first = await server.read(archiveUrl, { headers: {
    Origin: server.origin, Cookie: 'private-cookie', Authorization: 'Bearer private-token',
  } });
  assert.equal(first.status, 200, 'Actual localhost port must not be rejected as cross-origin');
  assert.equal(first.headers.get('Cache-Control'), 'no-store');
  const archive = await first.json();
  assert.equal(archive.posts[0].title, 'Published story 0');
  assert.equal(archive.posts[0].automaticTranslation, true);
  assert.equal('body' in archive.posts[0], false);
  assert.equal('translation' in archive.posts[0], false);
  assert.equal(archive.total, 1);
  current = { ...current, translation: { ...current.translation, title: 'Freshly updated story' } };
  assert.equal((await (await server.read(archiveUrl)).json()).posts[0].title, 'Freshly updated story');
  const article = await (await server.read('/api/news/station-story-0?lang=en')).json();
  assert.equal(article.post.body, 'Published article body.');
  assert.equal(article.post.canonicalUrl, 'https://rayanfm.net/news/station-story-0/?lang=en');
  const missing = await server.read('/api/news/missing?lang=en');
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'news_not_found' });
  const expired = await server.read('/api/news/expired?lang=en');
  assert.equal(expired.status, 410);
  assert.deepEqual(await expired.json(), { error: 'news_expired' });
  const unavailable = await server.read('/api/news/unavailable?lang=en');
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: 'news_unavailable' });
  const beforeInvalid = calls.length;
  for (const url of ['/api/news?page=0', '/api/news?page=1&page=2', '/api/news?lang=fr', '/api/news?draft=1', '/api/news/station-story-0?page=1']) {
    assert.equal((await server.read(url)).status, 400, url);
  }
  assert.equal((await server.read('/api/news/station-story-0/extra')).status, 404);
  assert.equal((await server.read(archiveUrl, { method: 'POST' })).status, 405);
  assert.equal(calls.length, beforeInvalid, 'Invalid requests must never reach the upstream public API');
  const head = await server.read('/api/news/expired', { method: 'HEAD' });
  assert.equal(head.status, 410);
  assert.equal(await head.text(), '');
  const older = await server.read('/api/news?page=2&lang=en');
  assert.equal(older.status, 404, 'A real missing page remains missing');
  for (const request of calls) {
    assert.equal(request.credentials, 'omit');
    assert.equal(request.redirect, 'manual');
    assert.equal(request.cache, 'no-store');
    assert.equal(request.headers.has('Cookie'), false);
    assert.equal(request.headers.has('Authorization'), false);
    assert.equal(request.headers.get('Origin'), 'https://rayanfm.net');
  }
  assert.equal((await server.read('/api/newsletter')).status, 418);
});

test('older local News pages use public sitemap pagination and article visibility instead of a rejected offset query', async t => {
  const calls = [];
  const provider = async (input, options) => {
    const request = input instanceof Request ? input : new Request(input, options);
    const url = new URL(request.url);
    calls.push(url);
    if (url.pathname === '/api/public/publications') return Response.json({ posts: Array.from({ length: 100 }, (_, index) => publication(index)), total: 101, nextOffset: 100 });
    if (url.href === 'https://rayanfm.net/news/sitemap-2.xml') return new Response('<?xml version="1.0"?><urlset><url><loc>https://rayanfm.net/news/</loc></url><url><loc>https://rayanfm.net/news/?lang=en</loc></url><url><loc>https://rayanfm.net/news/station-story-100/</loc></url><url><loc>https://rayanfm.net/news/station-story-100/?lang=en</loc></url></urlset>', { headers: { 'Content-Type': 'application/xml' } });
    if (url.pathname === '/api/public/publications/station-story-100') return Response.json(publication(100));
    throw new Error('Unexpected upstream URL ' + url.href);
  };
  const server = await httpFixture(t, provider);
  const response = await server.read('/api/news?page=2&lang=en');
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.page, 2); assert.equal(result.total, 101); assert.equal(result.nextPage, null);
  assert.equal(result.posts.length, 1);
  assert.equal(result.posts[0].slug, 'station-story-100');
  assert.equal(result.posts[0].title, 'Published story 100');
  assert.equal('body' in result.posts[0], false);
  assert.ok(calls.some(url => url.pathname === '/news/sitemap-2.xml'));
  assert.ok(calls.every(url => !url.search), 'Legacy public API does not accept offset or language queries');
  assert.equal(calls.filter(url => url.pathname === '/api/public/publications/station-story-100').length, 1);
});
