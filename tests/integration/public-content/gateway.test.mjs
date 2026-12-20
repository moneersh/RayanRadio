import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import worker, { createPublicContentWorker } from '../../../server/public-content/worker.mjs';

const origin = 'https://public-content.example.workers.dev';
const cms = 'https://rayanfm.net';
const metadataCms = 'https://admin.rayanfm.net';
const paths = ['/api/station-programs', '/api/staff', '/api/public/chairman-message', '/api/careers'];
const metadataPath = '/api/radio/metadata';
const websiteOrigins = ['https://rayanfm.net', 'https://www.rayanfm.net'];
const metadata = {
  station: 'Rayan FM', online: true, currentSong: 'Current broadcast', currentListeners: 102,
  bitrateKbps: 128, format: 'audio/aacp', sampleRateHz: 44100, coverArt: null,
  trackHistory: ['Earlier broadcast'], updatedAt: '2026-12-20T12:00:00.000Z', stale: false,
  historyUpdatedAt: '2026-12-20T12:00:00.000Z', historyStale: false,
};
const snapshots = {
  '/api/careers': { opportunities: [], settings: { accepting_applications: false } },
  '/api/station-programs': { programs: [{ id: 'published', slug: 'current-show', title: 'برنامج منشور', titleEn: 'Published program', isActive: true }], page: { title: 'برامجنا', titleEn: 'Our programs' }, updatedAt: '2026-12-11T12:00:00Z' },
  '/api/staff': { members: [{ id: 'public-presenter', nameAr: 'مقدمة الإذاعة', nameEn: 'Station presenter' }], metadata: { lastUpdated: '2026-12-11T11:00:00Z' } },
  '/api/public/chairman-message': { message: { name_ar: 'رئيس الإذاعة', name_en: 'Chairman', message_ar: 'الكلمة المنشورة', message_en: 'The published statement.', updated_at: '2026-12-11T10:00:00Z' } },
};
const json = value => Response.json(value);
const metadataJson = (websiteOrigin, headerChanges = {}) => Response.json(metadata, {
  headers: { 'Access-Control-Allow-Origin': websiteOrigin, Vary: 'Origin', ...headerChanges },
});

test('every supported read uses only the fixed public CMS service request and returns its current snapshot', async () => {
  const observed = [];
  const env = { CMS_SERVICE: { async fetch(request) {
    observed.push(request);
    return json(snapshots[new URL(request.url).pathname]);
  } }, CMS_DB: { prepare() { throw Error('The gateway must never access a database'); } }, PRIVATE_TOKEN: 'private-never-forward' };
  for (const path of paths) {
    const response = await worker.fetch(new Request(origin + path, { headers: { Cookie: 'session=private', Authorization: 'Bearer private',
      Origin: 'https://attacker.example', 'User-Agent': 'Private caller', 'X-Forwarded-Host': 'attacker.example', 'X-CMS-Token': 'private' } }), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), snapshots[path]);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  }
  assert.equal(observed.length, paths.length);
  observed.forEach((request, index) => {
    assert.equal(request.url, cms + paths[index]);
    assert.equal(request.method, 'GET');
    assert.equal(request.credentials, 'omit');
    assert.equal(request.redirect, 'manual');
    assert.deepEqual([...request.headers], [['accept', 'application/json']]);
    assert.ok(request.signal instanceof AbortSignal);
  });
  snapshots['/api/public/chairman-message'].message.message_en = 'A newly published replacement.';
  const next = await worker.fetch(new Request(origin + '/api/public/chairman-message'), env);
  assert.equal((await next.json()).message.message_en, 'A newly published replacement.');
});

test('queries, private routes, assets, arbitrary proxy paths and non-GET methods never reach the binding', async () => {
  let calls = 0;
  const env = { CMS_SERVICE: { fetch() { calls++; throw Error('Must not be called'); } } };
  for (const path of ['/api/admin/staff', '/api/station-programs/', '/api/staff?secret=value', '/api/staff?url=https://attacker.example', '/media/photo.webp', '/', '/admin/', '/https://attacker.example/api/staff']) {
    const response = await worker.fetch(new Request(origin + path), env);
    assert.equal(response.status, 404, path);
    assert.deepEqual(await response.json(), { error: 'not_found' });
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  }
  for (const method of ['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const response = await worker.fetch(new Request(origin + '/api/staff', { method }), env);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('Allow'), 'GET');
    assert.deepEqual(await response.json(), { error: 'method_not_allowed' });
  }
  assert.equal(calls, 0);
});

test('metadata forwards only a validated website Origin to the fixed public CMS route and preserves its CORS decision', async () => {
  const observed = [];
  const env = { CMS_SERVICE: { fetch(request) {
    observed.push(request);
    return metadataJson(request.headers.get('Origin'), {
      'Set-Cookie': 'private=session', 'Access-Control-Allow-Credentials': 'true', 'X-Private-Upstream': 'secret',
    });
  } }, CMS_DB: { prepare() { throw Error('The gateway must never access a database'); } } };
  for (const websiteOrigin of websiteOrigins) {
    const response = await worker.fetch(new Request(origin + metadataPath, { headers: {
      Origin: websiteOrigin, Authorization: 'Bearer private', Cookie: 'session=private',
      'User-Agent': 'Private caller', 'X-Forwarded-Host': 'attacker.example', 'X-CMS-Token': 'private',
    } }), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), metadata);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), websiteOrigin);
    assert.equal(response.headers.get('Vary'), 'Origin');
    assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null);
    assert.equal(response.headers.get('Set-Cookie'), null);
    assert.equal(response.headers.get('X-Private-Upstream'), null);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
  assert.equal(observed.length, websiteOrigins.length);
  observed.forEach((request, index) => {
    assert.equal(request.url, metadataCms + metadataPath);
    assert.equal(request.method, 'GET');
    assert.equal(request.credentials, 'omit');
    assert.equal(request.redirect, 'manual');
    assert.deepEqual([...request.headers], [['accept', 'application/json'], ['origin', websiteOrigins[index]]]);
  });
});

test('metadata rejects unknown origins, query strings, non-GET methods and other radio paths before any CMS call', async () => {
  let calls = 0;
  const env = { CMS_SERVICE: { fetch() { calls++; throw Error('Must not be called'); } } };
  for (const websiteOrigin of [undefined, '', 'null', 'https://attacker.example', 'http://rayanfm.net',
    'https://rayanfm.net/', 'https://rayanfm.net.attacker.example', 'https://rayanfm.net, https://www.rayanfm.net']) {
    const headers = websiteOrigin === undefined ? {} : { Origin: websiteOrigin };
    const response = await worker.fetch(new Request(origin + metadataPath, { headers }), env);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: 'origin_not_allowed' });
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  }
  for (const path of [metadataPath + '?', metadataPath + '?token=private', metadataPath + '?url=https://attacker.example',
    metadataPath + '/', metadataPath + '/private', '/api/radio/status', '/api/admin/radio']) {
    const response = await worker.fetch(new Request(origin + path, { headers: { Origin: websiteOrigins[0] } }), env);
    assert.equal(response.status, 404, path);
  }
  for (const method of ['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const response = await worker.fetch(new Request(origin + metadataPath, { method, headers: { Origin: websiteOrigins[0] } }), env);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('Allow'), 'GET');
  }
  assert.equal(calls, 0);
});

test('metadata does not manufacture successful CORS when the CMS rejects or omits it', async () => {
  const cases = [
    () => metadataJson('*'),
    () => metadataJson(websiteOrigins[1]),
    () => metadataJson(websiteOrigins[0], { Vary: 'Accept' }),
    () => json(metadata),
    () => new Response('{"error":"origin_not_allowed"}', { status: 403, headers: { 'Content-Type': 'application/json' } }),
  ];
  for (const fetch of cases) {
    const response = await worker.fetch(new Request(origin + metadataPath, { headers: { Origin: websiteOrigins[0] } }), { CMS_SERVICE: { fetch } });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: 'public_content_unavailable' });
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  }
  const response = await worker.fetch(new Request(origin + metadataPath, { headers: { Origin: websiteOrigins[0] } }), {
    CMS_SERVICE: { fetch: () => metadataJson(websiteOrigins[0], { Vary: 'Accept, ORIGIN' }) },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Vary'), 'Origin');
});

test('metadata has a 64KiB limit while the four existing feeds retain their larger bound', async () => {
  for (const declared of [false, true]) {
    let canceled = 0;
    const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': websiteOrigins[0], Vary: 'Origin' };
    if (declared) headers['Content-Length'] = '65537';
    const response = await worker.fetch(new Request(origin + metadataPath, { headers: { Origin: websiteOrigins[0] } }), {
      CMS_SERVICE: { fetch: () => new Response(new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(65537)); }, cancel() { canceled++; },
      }), { headers }) },
    });
    assert.equal(response.status, 502);
    assert.equal(canceled, 1);
  }
  const largePublicFeed = { members: [{ bio: 'x'.repeat(70000) }] };
  const response = await worker.fetch(new Request(origin + '/api/staff'), {
    CMS_SERVICE: { fetch: () => json(largePublicFeed) },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), largePublicFeed);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
});

test('metadata keeps the shared deadline for both a stalled service and a stalled body', async () => {
  const fast = createPublicContentWorker({ timeoutMs: 20 });
  for (const body of [false, true]) {
    let canceled = 0;
    let observed;
    const started = Date.now();
    const response = await fast.fetch(new Request(origin + metadataPath, { headers: { Origin: websiteOrigins[0] } }), {
      CMS_SERVICE: { fetch(request) {
        observed = request;
        return body ? new Response(new ReadableStream({ start() {}, cancel() { canceled++; } }), {
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': websiteOrigins[0], Vary: 'Origin' },
        }) : new Promise(() => {});
      } },
    });
    assert.equal(response.status, 503);
    assert.equal(observed.signal.aborted, true);
    assert.equal(canceled, body ? 1 : 0);
    assert.ok(Date.now() - started < 500);
  }
});

test('missing services and rejected, redirected, malformed or oversized upstream responses fail without reflecting details', async () => {
  const unconfigured = await worker.fetch(new Request(origin + '/api/staff'), {});
  assert.equal(unconfigured.status, 503);
  const cases = [
    () => { throw Error('https://private-provider.example/?token=secret'); },
    () => new Response('private upstream content', { status: 503 }),
    () => new Response(null, { status: 302, headers: { Location: 'https://private-provider.example/?token=secret' } }),
    () => new Response('<html>private challenge</html>', { headers: { 'Content-Type': 'text/html' } }),
    () => new Response('malformed private JSON', { headers: { 'Content-Type': 'application/json' } }),
    () => json(null), () => json([]), () => json('private primitive'),
    () => new Response('{}', { headers: { 'Content-Type': 'application/json', 'Content-Length': '3000000' } }),
    () => new Response('{}', { headers: { 'Content-Type': 'application/json', 'Content-Length': '-1' } }),
    () => new Response(JSON.stringify({ text: 'x'.repeat(2 * 1024 * 1024) }), { headers: { 'Content-Type': 'application/json' } }),
    () => new Response(new Uint8Array([123, 34, 120, 34, 58, 34, 255, 34, 125]), { headers: { 'Content-Type': 'application/json' } }),
  ];
  for (const upstream of cases) {
    const response = await worker.fetch(new Request(origin + '/api/staff'), { CMS_SERVICE: { fetch: upstream } });
    assert.equal(response.status, 502);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    assert.deepEqual(await response.json(), { error: 'public_content_unavailable' });
  }
});

test('an empty published directory and absent published chairman remain valid instead of restoring content', async () => {
  for (const snapshot of [{ programs: [], page: { title: 'البرامج' } }, { message: null }]) {
    const response = await worker.fetch(new Request(origin + '/api/station-programs'), { CMS_SERVICE: { fetch: () => json(snapshot) } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), snapshot);
  }
});

test('both a stalled binding and stalled response body obey one bounded deadline', async () => {
  const fast = createPublicContentWorker({ timeoutMs: 20 });
  for (const fetch of [() => new Promise(() => {}), () => new Response(new ReadableStream({ start() {} }), { headers: { 'Content-Type': 'application/json' } })]) {
    const started = Date.now();
    const response = await fast.fetch(new Request(origin + '/api/staff'), { CMS_SERVICE: { fetch } });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('Retry-After'), '60');
    assert.ok(Date.now() - started < 500);
    assert.deepEqual(await response.json(), { error: 'public_content_unavailable' });
  }
});

test('the production worker works with an actual Cloudflare service binding and exposes no other surface', async t => {
  const path = '/virtual/worker.mjs';
  const mf = new Miniflare(convertV4MiniflareOptions({ workers: [
    { name: 'gateway', compatibilityDate: '2026-11-20', modulesRoot: '/virtual', modules: [{ type: 'ESModule', path, contents: readFileSync(new URL('../../../server/public-content/worker.mjs', import.meta.url), 'utf8') }], serviceBindings: { CMS_SERVICE: 'cms-public' } },
    { name: 'cms-public', compatibilityDate: '2026-11-20', modules: true, script: `export default { fetch(request) {
      const url = new URL(request.url);
      const metadata = url.pathname === '${metadataPath}';
      const websiteOrigins = ${JSON.stringify(websiteOrigins)};
      const allowedHeaders = metadata ? ['accept', 'origin'] : ['accept'];
      const cmsOrigin = metadata ? '${metadataCms}' : '${cms}';
      if (url.origin !== cmsOrigin || request.method !== 'GET' || [...request.headers].some(([key]) => !allowedHeaders.includes(key)) || request.redirect !== 'manual') return new Response('private unsafe request', { status: 403 });
      if (metadata && !websiteOrigins.includes(request.headers.get('Origin'))) return new Response('private unsafe origin', { status: 403 });
      const snapshots = ${JSON.stringify(snapshots)};
      if (metadata) return Response.json(${JSON.stringify(metadata)}, { headers: { 'Access-Control-Allow-Origin': request.headers.get('Origin'), Vary: 'Origin' } });
      return Response.json(snapshots[url.pathname] || { private: 'Never route here' });
    }};` },
  ] }));
  t.after(() => mf.dispose());
  for (const path of paths) {
    const response = await mf.dispatchFetch(origin + path, { headers: { Authorization: 'Bearer secret', Cookie: 'private=secret' } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), snapshots[path]);
  }
  for (const websiteOrigin of websiteOrigins) {
    const response = await mf.dispatchFetch(origin + metadataPath, { headers: {
      Origin: websiteOrigin, Authorization: 'Bearer secret', Cookie: 'private=secret',
    } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), metadata);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), websiteOrigin);
    assert.equal(response.headers.get('Vary'), 'Origin');
  }
  assert.equal((await mf.dispatchFetch(origin + metadataPath, { headers: { Origin: 'https://attacker.example' } })).status, 403);
  assert.equal((await mf.dispatchFetch(origin + '/api/admin/staff')).status, 404);
});
