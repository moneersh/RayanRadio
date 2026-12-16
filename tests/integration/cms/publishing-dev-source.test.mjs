import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as nextTick } from 'node:timers/promises';
import { CmsError } from '../../../server/cms/errors.mjs';
import { createPublishedNewsSource } from '../../../server/cms/publishing-dev-source.mjs';

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
});
const post = number => ({ id: `post-${number}`, slug: `story-${number}`, title: `Published story ${number}`,
  body: `Current public article ${number}.`, summary: 'A station story.', author: 'Rayan FM', imageUrl: '',
  sourceLanguage: 'en', publishedAt: '2026-12-15T12:00:00.000Z', updatedAt: null,
});
const firstPage = total => ({ posts: Array.from({ length: Math.min(total, 100) }, (_, index) => post(index + 1)),
  total, nextOffset: total > 100 ? 100 : null,
});
const sitemap = slugs => new Response(`<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://rayanfm.net/news/</loc></url><url><loc>https://rayanfm.net/news/?lang=en</loc></url>
  ${slugs.map(slug => `<url><loc>https://rayanfm.net/news/${slug}/</loc></url><url><loc>https://rayanfm.net/news/${slug}/?lang=en</loc></url>`).join('')}
  </urlset>`, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
const isStatus = status => error => error instanceof CmsError && error.status === status;

test('legacy reads are fresh public GETs without credentials, forwarded headers, redirects or offset queries', async () => {
  const controller = new AbortController();
  const calls = [];
  let title = 'First reading';
  const source = createPublishedNewsSource({ signal: controller.signal, fetcher: async (url, options) => {
    calls.push({ url: new URL(url), options });
    if (new URL(url).pathname === '/api/public/publications') return json({ ...firstPage(1), posts: [{ ...post(1), title }] });
    return json({ ...post(1), title });
  } });
  assert.equal((await source.publicList({})).posts[0].title, title);
  title = 'Updated on the server';
  assert.equal((await source.publicList({})).posts[0].title, title);
  assert.equal((await source.publicGet({}, 'story-1')).title, title);
  assert.equal(calls.length, 3);
  for (const { url, options } of calls) {
    assert.equal(url.origin, 'https://admin.rayanfm.net'); assert.equal(url.search, '');
    assert.equal(options.method, 'GET'); assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual'); assert.equal(options.cache, 'no-store');
    assert.equal(options.signal, controller.signal);
    assert.deepEqual(options.headers, { Accept: 'application/json', Origin: 'https://rayanfm.net' });
    assert.equal(Object.keys(options.headers).some(key => /cookie|authorization/i.test(key)), false);
  }
});

test('older archives use ordered deduplicated sitemap slugs with four concurrent detail reads and truthful totals', async () => {
  let active = 0, maximum = 0;
  const requested = [];
  const source = createPublishedNewsSource({ fetcher: async url => {
    const { pathname } = new URL(url); requested.push(pathname);
    if (pathname === '/api/public/publications') return json(firstPage(205));
    const page = /^\/news\/sitemap-(\d+)\.xml$/.exec(pathname);
    if (page) return sitemap(Array.from({ length: Number(page[1]) === 2 ? 100 : 5 }, (_, index) => `story-${Number(page[1]) === 2 ? 101 + index : 201 + index}`));
    active++; maximum = Math.max(maximum, active);
    await nextTick(); active--;
    return json(post(Number(pathname.split('-').at(-1))));
  } });
  const second = await source.publicList({}, { offset: 100 });
  assert.equal(maximum, 4);
  assert.deepEqual(second.posts.map(value => value.slug), Array.from({ length: 100 }, (_, index) => `story-${index + 101}`));
  assert.equal(second.total, 205); assert.equal(second.nextOffset, 200);
  assert.equal(requested.filter(path => path === '/api/public/publications/story-101').length, 1);
  const third = await source.publicList({}, { offset: 200 });
  assert.deepEqual(third.posts.map(value => value.slug), ['story-201', 'story-202', 'story-203', 'story-204', 'story-205']);
  assert.equal(third.total, 205); assert.equal(third.nextOffset, null);
  assert.equal(requested.filter(path => path === '/api/public/publications').length, 2);
});

test('an XML preview target changes only the fetch destination, preserving public Origin and canonical validation', async () => {
  const calls = [];
  let previewCanonical = false;
  const source = createPublishedNewsSource({ siteOrigin: 'http://127.0.0.1:8790', fetcher: async (value, options) => {
    const url = new URL(value); calls.push({ url, options });
    if (url.pathname === '/api/public/publications') return json(firstPage(101));
    if (url.pathname === '/news/sitemap-2.xml') return previewCanonical
      ? new Response('<urlset><url><loc>http://127.0.0.1:8790/news/story-101/</loc></url></urlset>', { headers: { 'Content-Type': 'application/xml' } })
      : sitemap(['story-101']);
    return json(post(101));
  } });
  assert.deepEqual((await source.publicList({}, { offset: 100 })).posts.map(value => value.slug), ['story-101']);
  assert.deepEqual(calls.map(({ url }) => url.origin), ['https://admin.rayanfm.net', 'http://127.0.0.1:8790', 'https://admin.rayanfm.net']);
  for (const { options } of calls) assert.equal(options.headers.Origin, 'https://rayanfm.net');
  previewCanonical = true;
  await assert.rejects(source.publicList({}, { offset: 100 }), isStatus(503));
  assert.equal(calls.length, 5, 'A preview-host loc is not followed as an article address');
});

test('invalid offsets and slugs never reach upstream, and empty later pages preserve the known total', async () => {
  let calls = 0;
  const source = createPublishedNewsSource({ fetcher: async () => { calls++; return json(firstPage(1)); } });
  for (const offset of [-1, 1, 101, 1000001, Number.NaN]) await assert.rejects(source.publicList({}, { offset }), isStatus(400));
  for (const slug of ['', '../../private', 'upper-Case', 'a'.repeat(101)]) await assert.rejects(source.publicGet({}, slug), isStatus(404));
  assert.equal(calls, 0);
  assert.deepEqual(await source.publicList({}, { offset: 100 }), { posts: [], total: 1, nextOffset: null });
  assert.equal(calls, 1);
});

test('genuine article 400, 404 and 410 statuses remain typed while redirects and unavailable lists fail safely', async () => {
  for (const status of [400, 404, 410]) {
    const source = createPublishedNewsSource({ fetcher: async () => json({ error: 'PRIVATE_PROVIDER_DETAIL' }, status) });
    await assert.rejects(source.publicGet({}, 'story-1'), error => isStatus(status)(error) && !error.message.includes('PRIVATE_PROVIDER_DETAIL'));
    await assert.rejects(source.publicList({}), isStatus(503));
  }
  for (const response of [new Response(null, { status: 302, headers: { Location: 'https://private.example/' } }),
    new Response('<html>private error</html>', { headers: { 'Content-Type': 'text/html' } }), json({ ...post(1), slug: 'a-different-story' })]) {
    const source = createPublishedNewsSource({ fetcher: async () => response });
    await assert.rejects(source.publicGet({}, 'story-1'), isStatus(503));
  }
  const source = createPublishedNewsSource({ fetcher: async () => { throw Error('PRIVATE_NETWORK_DIAGNOSTIC'); } });
  await assert.rejects(source.publicList({}), error => isStatus(503)(error) && error.message === 'news_unavailable');
  const brokenStream = new Response(new ReadableStream({ start(controller) { controller.error(Error('PRIVATE_STREAM_DIAGNOSTIC')); } }), {
    headers: { 'Content-Type': 'application/json' },
  });
  await assert.rejects(createPublishedNewsSource({ fetcher: async () => brokenStream }).publicGet({}, 'story-1'),
    error => isStatus(503)(error) && error.message === 'news_unavailable');
});

test('malformed legacy metadata and inconsistent or unsafe sitemap pages never fabricate an archive', async () => {
  for (const value of [null, {}, { ...firstPage(101), nextOffset: null }, { ...firstPage(2), posts: [post(1), post(1)] },
    { ...firstPage(1), total: 2 }, { ...firstPage(0), total: -1 }, { ...firstPage(0), total: 1000101 }]) {
    const source = createPublishedNewsSource({ fetcher: async () => json(value) });
    await assert.rejects(source.publicList({}), isStatus(503));
  }
  for (const xml of [
    '<!DOCTYPE urlset [<!ENTITY private SYSTEM "file:///private">]><urlset></urlset>',
    '<urlset><url><loc>https://foreign.example/news/story-101/</loc></url></urlset>',
    '<urlset><url><loc>https://rayanfm.net/api/private/</loc></url></urlset>',
    '<urlset><url><loc>https://rayanfm.net/news/story-101/?token=secret</loc></url></urlset>',
    '<urlset><url><loc>https://user@rayanfm.net/news/story-101/</loc></url></urlset>',
    '<urlset></urlset>',
  ]) {
    const paths = [];
    const source = createPublishedNewsSource({ fetcher: async url => {
      const path = new URL(url).pathname; paths.push(path);
      return path === '/api/public/publications' ? json(firstPage(101)) : new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
    } });
    await assert.rejects(source.publicList({}, { offset: 100 }), isStatus(503));
    assert.deepEqual(paths, ['/api/public/publications', '/news/sitemap-2.xml']);
  }
});

test('an article removed between sitemap and detail reads never returns stale or expired content', async () => {
  for (const status of [404, 410]) {
    const source = createPublishedNewsSource({ fetcher: async url => {
      const { pathname } = new URL(url);
      if (pathname === '/api/public/publications') return json(firstPage(101));
      if (pathname === '/news/sitemap-2.xml') return sitemap(['story-101']);
      return json({ error: 'Removed in the meantime' }, status);
    } });
    await assert.rejects(source.publicList({}, { offset: 100 }), isStatus(503));
  }
});

test('response limits cancel declared or streamed oversized bodies before accepting their contents', async () => {
  let cancelled = false;
  const declared = new Response(new ReadableStream({ cancel() { cancelled = true; } }), {
    headers: { 'Content-Type': 'application/json', 'Content-Length': String(12 * 1024 * 1024 + 1) },
  });
  await assert.rejects(createPublishedNewsSource({ fetcher: async () => declared }).publicList({}), isStatus(503));
  assert.equal(cancelled, true);
  cancelled = false;
  const streamed = new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(512 * 1024 + 1)); }, cancel() { cancelled = true; } }), {
    headers: { 'Content-Type': 'application/json' },
  });
  await assert.rejects(createPublishedNewsSource({ fetcher: async () => streamed }).publicGet({}, 'story-1'), isStatus(503));
  assert.equal(cancelled, true);
});

test('the parent request signal cancels in-flight public reads and a pre-aborted request starts none', async () => {
  const controller = new AbortController();
  let started;
  const pending = new Promise(resolve => { started = resolve; });
  let calls = 0;
  const source = createPublishedNewsSource({ signal: controller.signal, fetcher: async (_url, options) => {
    calls++; assert.equal(options.signal, controller.signal); started();
    return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new globalThis.DOMException('Aborted', 'AbortError')), { once: true }));
  } });
  const read = source.publicGet({}, 'story-1');
  await pending;
  const rejected = assert.rejects(read, error => error.name === 'AbortError');
  controller.abort(); await rejected;
  await assert.rejects(source.publicList({}), error => error.name === 'AbortError');
  assert.equal(calls, 1);
});
