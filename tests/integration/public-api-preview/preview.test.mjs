import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setImmediate as nextTick } from 'node:timers/promises';
import { PREVIEW_API_MARKER, publicApiPreview } from '../../../config/public-api-preview.mjs';

const json = (body = { ok: true }, status = 200, headers = {}) => new globalThis.Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
});

async function fixture(t, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'rayan-public-preview-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dist = join(root, 'dist');
  await mkdir(join(dist, 'en', 'live'), { recursive: true });
  await writeFile(join(dist, 'index.html'), '<!doctype html><html><head><title>Home</title></head><body>Home<script type="module" src="/assets/main.js"></script></body></html>');
  await writeFile(join(dist, 'en', 'live', 'index.html'), '<!doctype html><html lang="en"><head><title>Live</title><link rel="canonical" href="https://rayanfm.net/en/live/"></head><body>Prerendered live</body></html>');
  const calls = [];
  let middleware;
  const plugin = publicApiPreview({
    fetcher: async (url, init) => { calls.push({ url, init }); return json(); }, ...options,
  });
  plugin.configurePreviewServer({ config: { root, build: { outDir: 'dist' } }, middlewares: { use(handler) { middleware = handler; } } });
  function request(url = '/', { method = 'GET', headers = {} } = {}) {
    const req = Object.assign(new EventEmitter(), { url, method, headers, aborted: false });
    const res = Object.assign(new EventEmitter(), { destroyed: false, writableEnded: false, headers: {} });
    let complete;
    const done = new Promise(resolve => { complete = resolve; });
    res.writeHead = (status, responseHeaders) => { res.status = status; res.headers = responseHeaders; };
    res.end = body => { res.body = body ? Buffer.from(body) : Buffer.alloc(0); res.writableEnded = true; res.emit('close'); complete(res); };
    middleware(req, res, () => { res.next = true; complete(res); });
    return { req, res, done };
  }
  return { root, dist, calls, plugin, request };
}

test('preview marker is injected before scripts into the requested prerendered document without changing files', async t => {
  const f = await fixture(t);
  const result = await f.request('/en/live/?play=1').done;
  const html = result.body.toString();
  assert.equal(result.status, 200);
  assert.match(html, /Prerendered live/);
  assert.match(html, /<title>Live<\/title>/);
  assert.ok(html.includes(PREVIEW_API_MARKER));
  assert.ok(html.indexOf(PREVIEW_API_MARKER) < html.indexOf('<title>'));
  assert.ok(html.includes('https://rayanfm.net/en/live/'));
  assert.equal(result.headers['Content-Type'], 'text/html; charset=utf-8');
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(result.headers['Content-Length'], String(result.body.byteLength));
  assert.ok(!(await readFile(join(f.dist, 'en', 'live', 'index.html'), 'utf8')).includes(PREVIEW_API_MARKER));
  assert.equal(f.plugin.configureServer, undefined);
  assert.equal(f.plugin.transformIndexHtml, undefined);
  assert.equal(f.calls.length, 0);
});

test('SPA fallback, direct HTML and HEAD navigation retain the marker while static assets pass through', async t => {
  const f = await fixture(t);
  for (const path of ['/', '/not-yet-prerendered/?lang=en', '/index.html', '/en/live']) {
    const result = await f.request(path).done;
    assert.equal(result.status, 200);
    assert.ok(result.body.toString().includes(PREVIEW_API_MARKER));
  }
  const head = await f.request('/en/live/', { method: 'HEAD' }).done;
  assert.equal(head.status, 200);
  assert.equal(head.body.length, 0);
  assert.ok(Number(head.headers['Content-Length']) > 0);
  for (const path of ['/assets/main.js', '/assets/style.css', '/favicon.ico', '/robots.txt']) {
    assert.equal((await f.request(path).done).next, true);
  }
});

test('public JSON reads use a fixed anonymous upstream and retain the exact route and query', async t => {
  const f = await fixture(t);
  const paths = [
    '/api/radio/metadata', '/api/radio/status', '/api/radio/countries',
    '/api/radio/schedule?start=2026-12-27&end=2026-12-28', '/api/staff', '/api/station-programs',
    '/api/public/newsroom', '/api/public/chairman-message', '/api/public/facebook-comments',
    '/api/news?page=2&lang=en', '/api/news/station-update?lang=ar', '/api/careers', '/api/careers/radio-presenter',
  ];
  for (const path of paths) {
    const result = await f.request(path, { headers: {
      origin: 'http://192.168.12.138:4174', cookie: 'session=private', authorization: 'Bearer private',
      'x-csrf-token': 'private', 'cf-access-jwt-assertion': 'private', referer: 'http://private.test/?token=private',
    } }).done;
    assert.equal(result.status, 200);
    assert.deepEqual(JSON.parse(result.body), { ok: true });
    const call = f.calls.at(-1);
    assert.equal(call.url, 'https://admin.rayanfm.net' + path);
    assert.deepEqual(call.init.headers, { Accept: 'application/json', Origin: 'https://rayanfm.net' });
    assert.equal(call.init.method, 'GET');
    assert.equal(call.init.credentials, 'omit');
    assert.equal(call.init.redirect, 'error');
    assert.equal(result.headers['Access-Control-Allow-Origin'], undefined);
  }
});

test('HEAD uses a public GET upstream without emitting a response body or upstream cookies', async t => {
  let call;
  const f = await fixture(t, { fetcher: async (url, init) => {
    call = { url, init };
    return json({ currentSong: 'Programme' }, 200, { 'Set-Cookie': 'private=value', Location: 'https://private.test', 'X-Private': 'secret' });
  } });
  const result = await f.request('/api/radio/status', { method: 'HEAD' }).done;
  assert.equal(call.init.method, 'GET');
  assert.equal(result.status, 200);
  assert.equal(result.body.length, 0);
  assert.equal(result.headers['Set-Cookie'], undefined);
  assert.equal(result.headers.Location, undefined);
  assert.equal(result.headers['X-Private'], undefined);
});

test('public status errors remain JSON with their original status', async t => {
  for (const status of [400, 403, 404, 410, 429, 503]) {
    const f = await fixture(t, { fetcher: async () => json({ error: 'public_unavailable' }, status) });
    const result = await f.request('/api/news/missing').done;
    assert.equal(result.status, status);
    assert.deepEqual(JSON.parse(result.body), { error: 'public_unavailable' });
    assert.equal(result.headers['Cache-Control'], 'no-store');
  }
});

test('preview denies writes, private APIs, application submissions, music streams and unapproved paths', async t => {
  const f = await fixture(t);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const result = await f.request('/api/radio/status', { method }).done;
    assert.equal(result.status, 405);
    assert.equal(result.headers.Allow, 'GET, HEAD');
  }
  for (const path of ['/api', '/api/admin/users', '/api/radio/stream', '/api/radio/status/extra', '/api/careers/radio-presenter/apply',
    '/api/contact', '/api/anything?url=https://private.test', '/media', '/media/private.txt']) {
    const result = await f.request(path).done;
    assert.equal(result.status, 404, path);
    assert.equal(result.next, undefined, path);
  }
  assert.equal(f.calls.length, 0);
});

test('public image reads allow only image bodies while RSS and sitemap use the public website', async t => {
  const calls = [];
  const f = await fixture(t, { fetcher: async (url, init) => {
    calls.push({ url, init });
    return url.includes('/media/') ? new globalThis.Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } })
      : new globalThis.Response('<?xml version="1.0"?><rss/>', { headers: { 'Content-Type': 'application/rss+xml' } });
  } });
  const image = await f.request('/media/photo.webp').done;
  assert.equal(image.status, 200);
  assert.equal(image.headers['Content-Type'], 'image/png');
  assert.equal(calls[0].url, 'https://admin.rayanfm.net/media/photo.webp');
  for (const path of ['/news/rss.xml?lang=en', '/news/sitemap.xml', '/news/sitemap-2.xml']) {
    const result = await f.request(path).done;
    assert.equal(result.status, 200);
    assert.equal(calls.at(-1).url, 'https://rayanfm.net' + path);
    assert.match(result.body.toString(), /<rss/);
  }
});

test('malformed, encoded traversal, absolute and oversized paths never reach upstream or local files', async t => {
  const f = await fixture(t);
  for (const path of ['/../private.html', '/en/../../private.html', '/%2e%2e/private.html', '/en/%2Fprivate.html', '/en/%5cprivate',
    '/%00private', '/%invalid', '//private.test/api/radio/status', 'https://private.test/', '/en\\private', '/' + 'a'.repeat(4096)]) {
    assert.equal((await f.request(path).done).status, 400, path);
  }
  assert.equal(f.calls.length, 0);
});

test('HTML symlinks outside dist are rejected before reading files or serving the SPA fallback', async t => {
  const f = await fixture(t);
  const outside = join(f.root, 'outside');
  await mkdir(outside);
  await writeFile(join(outside, 'index.html'), '<html><head></head><body>Private</body></html>');
  await symlink(outside, join(f.dist, 'escape'));
  await symlink(join(outside, 'index.html'), join(f.dist, 'private.html'));
  for (const path of ['/escape/', '/escape/missing/', '/private.html']) {
    const result = await f.request(path).done;
    assert.equal(result.status, 404);
    assert.ok(!result.body.toString().includes('Private'));
  }
});

test('header limits and GET bodies are rejected without reaching the upstream', async t => {
  const f = await fixture(t, { maxHeaderBytes: 100 });
  assert.equal((await f.request('/api/radio/status', { headers: { cookie: 'a'.repeat(200) } }).done).status, 431);
  for (const headers of [{ 'content-length': '1' }, { 'transfer-encoding': 'chunked' }]) {
    assert.equal((await f.request('/api/radio/status', { headers }).done).status, 400);
  }
  assert.equal(f.calls.length, 0);
});

test('redirects, HTML challenges and oversized upstream headers never escape the adapter', async t => {
  for (const fetcher of [
    async () => new globalThis.Response(null, { status: 302, headers: { Location: 'https://private.test' } }),
    async () => new globalThis.Response('<html>Challenge</html>', { status: 403, headers: { 'Content-Type': 'text/html' } }),
    async () => json({ ok: true }, 200, { 'X-Large': 'a'.repeat(200) }),
  ]) {
    const f = await fixture(t, { fetcher, maxHeaderBytes: 100 });
    const result = await f.request('/api/radio/metadata').done;
    assert.equal(result.status, 502);
    assert.deepEqual(JSON.parse(result.body), { error: 'preview_api_unavailable' });
    assert.equal(result.headers.Location, undefined);
  }
});

test('declared and streamed response bodies have strict JSON and image limits', async t => {
  for (const [path, type, headers] of [
    ['/api/radio/status', 'application/json', { 'Content-Length': '100' }],
    ['/api/news', 'application/json', {}],
    ['/media/photo.png', 'image/png', {}],
  ]) {
    const f = await fixture(t, { maxJsonBytes: 16, maxImageBytes: 16,
      fetcher: async () => new globalThis.Response('x'.repeat(100), { headers: { 'Content-Type': type, ...headers } }),
    });
    assert.equal((await f.request(path).done).status, 502);
  }
});

test('oversized HTML is not sent or modified on disk', async t => {
  const f = await fixture(t, { maxHtmlBytes: 20 });
  assert.equal((await f.request('/').done).status, 500);
  assert.ok(!(await readFile(join(f.dist, 'index.html'), 'utf8')).includes(PREVIEW_API_MARKER));
});

test('deadline bounds even a noncooperative fetcher and client disconnect aborts upstream work', async t => {
  let signal;
  const f = await fixture(t, { timeoutMs: 20, fetcher: async (_url, init) => {
    signal = init.signal;
    return new Promise(() => {});
  } });
  const result = await f.request('/api/radio/status').done;
  assert.equal(result.status, 504);
  assert.equal(signal.aborted, true);
  assert.deepEqual(JSON.parse(result.body), { error: 'preview_api_timeout' });
  const pending = f.request('/api/radio/status');
  pending.res.destroyed = true;
  pending.res.emit('close');
  await nextTick();
  assert.equal(signal.aborted, true);
  assert.equal(pending.res.writableEnded, false);
});

test('upstream configuration accepts fixed HTTPS or loopback targets and rejects URLs with private URL fields', () => {
  assert.doesNotThrow(() => publicApiPreview({ apiOrigin: 'http://127.0.0.1:8789' }));
  for (const apiOrigin of ['http://private.test', 'https://user:pass@admin.rayanfm.net', 'https://admin.rayanfm.net/api',
    'https://admin.rayanfm.net?secret=1', 'https://admin.rayanfm.net/#private']) {
    assert.throws(() => publicApiPreview({ apiOrigin }));
  }
});
