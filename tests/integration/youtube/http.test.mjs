import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createYouTubeWorker } from '../../../server/youtube/worker.mjs';
import { CatalogError } from '../../../server/youtube/store.mjs';

const now = Date.parse('2026-11-17T18:00:00Z');
const origin = 'https://rayanfm.net';
const channelId = `UC${'a'.repeat(22)}`;
const categoryId = `PL${'b'.repeat(32)}`;
const env = { YOUTUBE_DB: {}, YOUTUBE_API_KEY: 'fake-private-key', YOUTUBE_ALLOWED_ORIGINS: `${origin},https://www.rayanfm.net` };
const request = (path, options) => new Request(`https://youtube-api.example.com${path}`, options);

function fixture({ expiresAt = now + 3600000, store: storeOverrides = {}, service: serviceOverrides = {} } = {}) {
  const calls = [];
  const logs = [];
  const data = { channel: { id: channelId, handle: 'RayanFMRadio', title: 'Rayan FM', url: 'https://www.youtube.com/@RayanFMRadio' }, categories: [], totalVideos: 0, syncedAt: new Date(now).toISOString(), status: 'empty' };
  const health = { status: 'ok', channelId, hasCatalog: true, syncedAt: data.syncedAt, lastFullAt: data.syncedAt, activeSync: false, lastErrorCode: null };
  const store = {
    async publicPrograms() { calls.push(['programs']); return { data, expiresAt }; },
    async publicVideos(query) { calls.push(['videos', query]); return { data: { videos: [], nextCursor: null, syncedAt: data.syncedAt }, expiresAt }; },
    async health() { calls.push(['health']); return health; },
    async hasReady() { calls.push(['ready']); return false; },
    ...storeOverrides,
  };
  const service = { async processPending() { calls.push(['process']); return 'processed'; }, ...serviceOverrides };
  const worker = createYouTubeWorker({ storeFactory: () => store, serviceFactory: () => service, logger: { error: value => logs.push(value) }, now: () => now });
  return { calls, logs, worker, data, health, get: (path, headers = {}, bindings = env) => worker.fetch(request(path, { headers: { Origin: origin, ...headers } }), bindings) };
}

test('public YouTube GET endpoints read only the saved cache and never start synchronization', async () => {
  const f = fixture();
  for (const frontend of [origin, 'https://www.rayanfm.net']) {
    const programs = await f.get('/api/programs', { Origin: frontend });
    assert.equal(programs.status, 200);
    assert.deepEqual(await programs.json(), f.data);
    assert.equal(programs.headers.get('access-control-allow-origin'), frontend);
    assert.equal(programs.headers.get('vary'), 'Origin');
    assert.equal(programs.headers.get('x-content-type-options'), 'nosniff');
    const videos = await f.get('/api/videos?limit=1', { Origin: frontend });
    assert.equal(videos.status, 200);
    assert.deepEqual(await videos.json(), { videos: [], nextCursor: null, syncedAt: f.data.syncedAt });
  }
  assert.deepEqual(f.calls, [['programs'], ['videos', { limit: 1, category: '', cursor: null }], ['programs'], ['videos', { limit: 1, category: '', cursor: null }]]);
  assert.equal(f.logs.length, 0);
});

test('cached catalog reads remain available without a Google API key while readiness fails closed', async () => {
  const f = fixture();
  const missingKey = { ...env, YOUTUBE_API_KEY: undefined };
  assert.equal((await f.get('/api/programs', {}, missingKey)).status, 200);
  assert.equal((await f.get('/api/videos', {}, missingKey)).status, 200);
  assert.equal((await f.get('/api/health', {}, missingKey)).status, 503);
  assert.equal((await f.get('/api/programs', {}, { ...env, YOUTUBE_DB: undefined })).status, 503);
  assert.deepEqual(f.calls, [['programs'], ['videos', { limit: 18, category: '', cursor: null }]]);
});

test('public health has no cache and does not perform Google calls', async () => {
  const f = fixture();
  const response = await f.get('/api/health');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), f.health);
  assert.deepEqual(f.calls, [['health']]);
  assert.equal(JSON.stringify(f.health).includes(env.YOUTUBE_API_KEY), false);
});

test('manual synchronization is not exposed through the public HTTP Worker', async () => {
  const f = fixture();
  for (const path of ['/api/admin/youtube-sync','/api/admin/youtube-sync/refresh','/api/sync']) {
    assert.equal((await f.get(path)).status,404);
    assert.equal((await f.worker.fetch(request(path,{method:'POST'}),env)).status,404);
  }
  assert.deepEqual(f.calls,[]);
});

test('malicious or unknown query parameters are rejected before cache queries or synchronization', async () => {
  const f = fixture();
  for (const path of [
    '/api/videos?key=private', '/api/videos?apiKey=private', '/api/videos?channelId=UCother',
    '/api/videos?url=https://attacker.example', '/api/videos?sync=1', '/api/videos?refresh=1',
    '/api/programs?key=private', '/api/programs?limit=1', '/api/health?url=https://attacker.example',
    '/api/videos?limit=1&limit=2', '/api/videos?category=a&category=b', '/api/videos?cursor=a&cursor=b',
  ]) {
    const response = await f.get(path);
    assert.equal(response.status, 400, path);
    assert.deepEqual(await response.json(), { error: 'invalid_query' });
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.deepEqual(f.calls, []);
});

test('video query parsing accepts bounded public filters and rejects malformed limits, IDs and cursors', async () => {
  const f = fixture();
  assert.equal((await f.get(`/api/videos?limit=24&category=${categoryId}&cursor=opaque_cursor-1`)).status, 200);
  assert.deepEqual(f.calls, [['videos', { limit: 24, category: categoryId, cursor: 'opaque_cursor-1' }]]);
  f.calls.length = 0;
  for (const query of ['limit=0', 'limit=25', 'limit=-1', 'limit=1.5', 'limit=01', 'limit=NaN', 'limit=',
    'category=', 'category=bad%27OR%201=1', `category=${'p'.repeat(151)}`,
    'cursor=', 'cursor=https%3A%2F%2Fattacker.example', 'cursor=bad%0Atoken', `cursor=${'c'.repeat(1025)}`]) {
    assert.equal((await f.get(`/api/videos?${query}`)).status, 400, query);
  }
  assert.deepEqual(f.calls, []);
});

test('cursor validation errors from the durable adapter are returned safely without calling the sync service', async () => {
  const f = fixture({ store: { async publicVideos() { throw new CatalogError('invalid_cursor', 400); } } });
  const response = await f.get('/api/videos?cursor=old_catalog_cursor');
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'invalid_cursor' });
  assert.deepEqual(f.calls, []);
});

test('YouTube CORS rejects unapproved origins and permits origin-free server-side public reads', async () => {
  const f = fixture();
  for (const frontend of ['https://attacker.example', 'https://rayanfm.net.attacker.example', 'null', 'http://rayanfm.net']) {
    const response = await f.get('/api/programs', { Origin: frontend });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: 'origin_not_allowed' });
    assert.equal(response.headers.has('access-control-allow-origin'), false);
  }
  assert.deepEqual(f.calls, []);
  const publicRead = await f.worker.fetch(request('/api/programs'), env);
  assert.equal(publicRead.status, 200);
  assert.equal(publicRead.headers.has('access-control-allow-origin'), false);
  assert.deepEqual(f.calls, [['programs']]);
});

test('preflight permits GET with Accept only and refuses write methods, credentials and untrusted origins', async () => {
  const f = fixture();
  for (const frontend of [origin, 'https://www.rayanfm.net']) {
    const response = await f.worker.fetch(request('/api/videos', { method: 'OPTIONS', headers: {
      Origin: frontend, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'accept',
    } }), env);
    assert.equal(response.status, 204);
    assert.equal(await response.text(), '');
    assert.equal(response.headers.get('access-control-allow-origin'), frontend);
    assert.equal(response.headers.get('access-control-allow-methods'), 'GET');
    assert.equal(response.headers.get('access-control-allow-headers'), 'Accept');
    assert.equal(response.headers.has('access-control-allow-credentials'), false);
  }
  for (const headers of [
    { 'Access-Control-Request-Method': 'GET' },
    { Origin: 'https://attacker.example', 'Access-Control-Request-Method': 'GET' },
    { Origin: origin, 'Access-Control-Request-Method': 'POST' },
    { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
    { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'cookie' },
    { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'content-type' },
  ]) assert.equal((await f.worker.fetch(request('/api/videos', { method: 'OPTIONS', headers }), env)).status, 403);
  assert.deepEqual(f.calls, []);
});

test('write methods and unknown routes fail closed without performing any cache or Google work', async () => {
  const f = fixture();
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
    const response = await f.worker.fetch(request('/api/videos', { method }), env);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET, OPTIONS');
  }
  assert.equal((await f.get('/api/sync')).status, 404);
  assert.equal((await f.get('/api/videos/unknown')).status, 404);
  assert.deepEqual(f.calls, []);
});

test('public catalog cache lifetimes are capped at five minutes and clamped to data expiration', async () => {
  for (const [remaining, policy] of [
    [86400000, 'public, max-age=300, s-maxage=300, must-revalidate'],
    [45999, 'public, max-age=45, s-maxage=45, must-revalidate'],
    [1000, 'public, max-age=1, s-maxage=1, must-revalidate'],
    [999, 'no-store'], [0, 'no-store'], [-1000, 'no-store'],
  ]) {
    const f = fixture({ expiresAt: now + remaining });
    for (const path of ['/api/programs', '/api/videos']) assert.equal((await f.get(path)).headers.get('cache-control'), policy);
  }
});

test('storage failures and invalid origin configuration return sanitized errors without leaking fields or API keys', async () => {
  const f = fixture({ store: { async publicPrograms() { throw new Error(`private@example.com ${env.YOUTUBE_API_KEY}`); } } });
  const response = await f.get('/api/programs');
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'service_unavailable' });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(f.logs, ['{"event":"youtube_api_failed"}']);
  const badConfig = await f.get('/api/videos', {}, { ...env, YOUTUBE_ALLOWED_ORIGINS: 'https://rayanfm.net/' });
  assert.equal(badConfig.status, 503);
  assert.deepEqual(await badConfig.json(), { error: 'youtube_not_configured' });
});

function batch() {
  const calls = [];
  return { calls, ackAll() { calls.push(['ack']); }, retryAll(options) { calls.push(['retry', options]); } };
}

test('queue processing chains another bounded work unit only after durable success and eligible work remains', async () => {
  let published = 0;
  const f = fixture({ store: { async hasReady() { return true; } } });
  const bindings = { ...env, YOUTUBE_SYNC_QUEUE: { async send(body) { published++; assert.deepEqual(body, { type: 'youtube-sync' }); } } };
  const queued = batch();
  await f.worker.queue(queued, bindings);
  assert.equal(published, 1);
  assert.deepEqual(f.calls, [['process']]);
  assert.deepEqual(queued.calls, [['ack']]);
});

test('queue contention and transient failures delay retries without hot loops or starting extra work', async () => {
  for (const status of ['busy', 'retry']) {
    const f = fixture({ service: { async processPending() { f.calls.push(['process']); return status; } } });
    const queued = batch();
    await f.worker.queue(queued, { ...env, YOUTUBE_SYNC_QUEUE: { send() { assert.fail('Busy work must not publish another wake-up'); } } });
    assert.deepEqual(queued.calls, [['retry', { delaySeconds: 30 }]]);
    assert.deepEqual(f.calls, [['process']]);
  }
  const idle = fixture({ service: { async processPending() { return 'idle'; } } });
  const queued = batch();
  await idle.worker.queue(queued, { ...env, YOUTUBE_SYNC_QUEUE: { send() { assert.fail('Idle queues must not loop'); } } });
  assert.deepEqual(queued.calls, [['ack']]);
  assert.deepEqual(idle.calls, []);
});

test('queue publication failure retries the wake-up while cron remains a safe durable fallback', async () => {
  const f = fixture({ store: { async hasReady() { return true; } } });
  const bindings = { ...env, YOUTUBE_SYNC_QUEUE: { async send() { throw new Error(`private@example.com ${env.YOUTUBE_API_KEY}`); } } };
  const queued = batch();
  await f.worker.queue(queued, bindings);
  assert.deepEqual(queued.calls, [['retry', { delaySeconds: 30 }]]);
  assert.deepEqual(f.logs, ['{"event":"youtube_queue_failed"}']);
  await f.worker.scheduled({}, bindings);
  assert.deepEqual(f.calls, [['process'], ['process']]);
  assert.deepEqual(f.logs, ['{"event":"youtube_queue_failed"}', '{"event":"youtube_queue_publish_failed"}']);
});
