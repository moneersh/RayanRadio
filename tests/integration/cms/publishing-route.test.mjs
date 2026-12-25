import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { csrfToken } from '../../../server/cms/auth.mjs';

const origin = 'https://admin.rayanfm.net';
const base = '/api/admin/publishing';
const identity = { email: 'rayanfm90.2@gmail.com', sub: 'manager', token: 'publishing-test-session' };
const draft = { id: 'post-1', revision: 1, title: 'Station news', slug: 'station-news', body: 'Public content', state: 'draft', channels: ['website'] };
async function fixture() {
  const calls = [];
  let signedIn = true, limited = false;
  const env = { CMS_DB: {}, CMS_CSRF_SECRET: 'publishing-route-only-secret-over-thirty-two-characters' };
  const center = Object.fromEntries(['status', 'list', 'get', 'create', 'update', 'command', 'publicList', 'publicGet', 'tick'].map(method => [method, async (...args) => {
    calls.push({ method, args: args.slice(1) });
    return method === 'list' || method === 'publicList' ? { posts: [] } : method === 'status' ? { enabled: false } : structuredClone(draft);
  }]));
  // This fixture isolates HTTP/session/CSRF behavior. The real editorial
  // authorization and database effects are exercised by newsroom route tests.
  const newsroomEditorial = {
    status: env => center.status(env), list: (env, options) => center.list(env, options), get: (env, id) => center.get(env, id),
    create: (env, input, access) => center.create(env, input, access.email),
    update: (env, id, input, access) => center.update(env, id, input, access.email),
    command: (env, id, action, input, access) => center.command(env, id, action, input, access.email),
  };
  const worker = createCmsWorker({ publishingCenter: center, newsroomEditorial,
    authenticate: async () => { if (!signedIn) throw new CmsError('sign_in_required', 401); return identity; },
    storeFactory: () => ({ async consumeWriteRate(actor) { calls.push({ method: 'rate', actor }); if (limited) throw new CmsError('cms_write_rate_limited', 429); } }),
    logger: { error() {} },
  });
  const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': await csrfToken(identity, env) };
  return { worker, env, center, calls, headers, setSignedIn: value => { signedIn = value; }, setLimited: value => { limited = value; },
    read: (path, options = {}) => worker.fetch(new Request(origin + path, options), env),
    write: (path, data, options = {}) => worker.fetch(new Request(origin + path, { method: 'POST', headers, body: JSON.stringify(data), ...options }), env),
  };
}

test('publishing reads authenticate first and never expose CORS or provider configuration anonymously', async () => {
  const f = await fixture();
  f.setSignedIn(false);
  assert.equal((await f.read(`${base}/status`)).status, 401);
  assert.equal((await f.write(`${base}/posts`, draft)).status, 401);
  assert.deepEqual(f.calls, []);
  f.setSignedIn(true);
  const response = await f.read(`${base}/status`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.deepEqual(await response.json(), { enabled: false });
  assert.equal((await f.read(`${base}/posts`)).status, 200);
  assert.equal((await f.read(`${base}/posts/post-1`)).status, 200);
  assert.deepEqual(f.calls.map(item => item.method), ['status', 'list', 'get']);
});

test('private post pagination is bounded and cannot be applied to other routes or writes', async () => {
  const f = await fixture();
  assert.equal((await f.read(`${base}/posts?offset=100`)).status, 200);
  assert.deepEqual(f.calls, [{ method: 'list', args: [{ offset: 100, deleted: false }] }]);
  f.calls.length = 0;
  for (const query of ['offset=-1', 'offset=1000001', 'offset=0&offset=100', 'offset=abc', 'token=value', 'offset=1.5', 'deleted=0', 'deleted=1&deleted=1', 'deleted=true']) {
    assert.equal((await f.read(`${base}/posts?${query}`)).status, 400);
  }
  assert.equal((await f.write(`${base}/posts?offset=100`, draft)).status, 400);
  assert.equal((await f.read(`${base}/posts/post-1?offset=100`)).status, 400);
  assert.deepEqual(f.calls, []);
});

test('the Deleted library is an authenticated read-only filter with its own pagination', async () => {
  const f = await fixture();
  assert.equal((await f.read(`${base}/posts?deleted=1&offset=100`)).status, 200);
  assert.deepEqual(f.calls, [{ method: 'list', args: [{ offset: 100, deleted: true }] }]);
  f.calls.length = 0;
  f.setSignedIn(false);
  assert.equal((await f.read(`${base}/posts?deleted=1`)).status, 401);
  assert.equal((await f.write(`${base}/posts/post-1/delete`, { revision: 1 })).status, 401);
  assert.equal((await f.write(`${base}/posts/post-1/restore`, { revision: 1 })).status, 401);
  assert.deepEqual(f.calls, []);
});

test('every mutation requires same-origin session-bound CSRF and consumes the existing write limit', async () => {
  const f = await fixture();
  for (const headers of [{ ...f.headers, Origin: 'https://evil.example' }, { ...f.headers, 'X-CSRF-Token': 'wrong' }, { ...f.headers, 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await f.write(`${base}/posts`, draft, { headers })).status, 403);
  }
  assert.deepEqual(f.calls, []);
  f.setLimited(true);
  assert.equal((await f.write(`${base}/posts`, draft)).status, 429);
  assert.equal(f.calls.some(item => item.method === 'create'), false);
  f.setLimited(false);
  const created = await f.write(`${base}/posts`, draft);
  assert.equal(created.status, 201);
  await f.write(`${base}/posts/post-1`, { ...draft, revision: 1 }, { method: 'PUT' });
  for (const action of ['submit', 'return', 'approve', 'schedule', 'cancel', 'retry', 'expiry', 'retry-removal', 'delete', 'restore', 'unpublish', 'translate']) await f.write(`${base}/posts/post-1/${action}`, { revision: 1 });
  const writes = f.calls.filter(item => ['create', 'update', 'command'].includes(item.method));
  assert.deepEqual(writes.map(item => item.method), ['create', 'update', ...Array(12).fill('command')]);
  assert.equal(writes.every(item => item.args.at(-1) === identity.email), true);
  assert.deepEqual(writes.filter(item => item.method === 'command').map(item => item.args[1]), ['submit', 'return', 'approve', 'schedule', 'cancel', 'retry', 'expiry', 'retry-removal', 'delete', 'restore', 'unpublish', 'translate']);
});

test('invalid routes, methods, cross-site reads, encoded bodies and oversized JSON fail before publishing', async () => {
  const f = await fixture();
  assert.equal((await f.read(`${base}/posts`, { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await f.read(`${base}/status?token=not-accepted`)).status, 400);
  assert.equal((await f.write(`${base}/posts/post-1/not-an-action`, {})).status, 404);
  assert.equal((await f.write(`${base}/status`, {})).status, 405);
  assert.equal((await f.read(`${base}/posts/post-1/approve`)).status, 405);
  assert.equal((await f.write(`${base}/posts`, draft, { headers: { ...f.headers, 'Content-Encoding': 'gzip' } })).status, 415);
  assert.equal((await f.write(`${base}/posts`, { body: 'a'.repeat(256 * 1024) })).status, 413);
  assert.deepEqual(f.calls, []);
});

test('unpublish requires the authenticated same-origin revision-bound mutation route', async () => {
  const f = await fixture(), path = `${base}/posts/post-1/unpublish`;
  assert.equal((await f.read(path)).status, 405);
  assert.equal((await f.write(path, { revision: 1 }, { headers: { ...f.headers, 'X-CSRF-Token': 'wrong' } })).status, 403);
  assert.equal((await f.write(`${path}?force=1`, { revision: 1 })).status, 400);
  f.setSignedIn(false);
  assert.equal((await f.write(path, { revision: 1 })).status, 401);
  assert.deepEqual(f.calls, []);
});

test('public publication reads use only public methods with bounded CORS and no draft fallback', async () => {
  const f = await fixture();
  f.setSignedIn(false);
  assert.equal((await f.read('/api/public/publications')).status, 200);
  assert.equal((await f.read('/api/public/publications/station-news')).status, 200);
  assert.deepEqual(f.calls.map(item => item.method), ['publicList', 'publicGet']);
  const allowed = await f.read('/api/public/publications', { headers: { Origin: 'https://rayanfm.net' } });
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), 'https://rayanfm.net');
  assert.equal(allowed.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal((await f.read('/api/public/publications', { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await f.write('/api/public/publications', {})).status, 405);
  assert.equal((await f.read('/api/public/publications?draft=1')).status, 400);
  f.center.publicGet = async () => { throw new CmsError('publishing_not_found', 404); };
  assert.equal((await f.read('/api/public/publications/station-news')).status, 404);
});

test('minute publishing is independent of fifteen-minute reporting jobs and the kill switch', async () => {
  const calls = [], logs = [], tasks = [];
  const worker = createCmsWorker({
    publishingCenter: { async tick() { calls.push('publishing'); throw new Error('private-provider-detail'); } },
    facebookComments: { async synchronize() { calls.push('facebook'); } },
    radioHistory: { async collect() { calls.push('radio'); } }, logger: { error: value => logs.push(JSON.parse(value)) },
  });
  const env = { CMS_PUBLISHING_ENABLED: 'true' }, context = { waitUntil: promise => tasks.push(promise) };
  await worker.scheduled({ cron: '* * * * *' }, env, context); await Promise.all(tasks.splice(0));
  assert.deepEqual(calls.splice(0), ['publishing']);
  assert.deepEqual(logs.splice(0), [{ event: 'cms_publishing_scheduled_failed' }]);
  await worker.scheduled({ cron: '*/15 * * * *' }, env, context); await Promise.all(tasks.splice(0));
  assert.deepEqual(calls.sort(), ['facebook', 'radio']); calls.length = 0;
  await worker.scheduled({ cron: '* * * * *' }, {}, context); await Promise.all(tasks.splice(0));
  assert.deepEqual(calls, []);
});

test('search discovery reuses fifteen-minute reporting independently of publishing and its own kill switch', async () => {
  const calls = [], logs = [], tasks = [];
  const worker = createCmsWorker({
    publishingDiscovery: { async synchronize(env) { calls.push(['discovery', env]); throw new Error('private-network-detail'); } },
    contentDiscovery: { async synchronize(env) { calls.push(['content-discovery', env]); throw new Error('private-network-detail'); } },
    publishingCenter: { async tick() { calls.push('publishing'); }, async expire() { calls.push('expiry'); } },
    facebookComments: { async synchronize() { calls.push('facebook'); } },
    radioHistory: { async collect() { calls.push('radio'); } },
    logger: { error: message => logs.push(JSON.parse(message)) },
  });
  const env = { CMS_SEARCH_DISCOVERY_ENABLED: 'true', CMS_PUBLISHING_ENABLED: 'true', CMS_EXPIRY_ENABLED: 'true' };
  const context = { waitUntil: task => tasks.push(task) };
  await worker.scheduled({ cron: '*/15 * * * *' }, env, context); await Promise.all(tasks.splice(0));
  assert.deepEqual(calls.splice(0), [['discovery', env], ['content-discovery', env], 'facebook', 'radio']);
  assert.deepEqual(logs.splice(0), [{ event: 'cms_publication_discovery_scheduled_failed' }, { event: 'cms_content_discovery_scheduled_failed' }]);
  await worker.scheduled({ cron: '*/15 * * * *' }, {}, context); await Promise.all(tasks.splice(0));
  assert.deepEqual(calls.splice(0).sort(), ['facebook', 'radio']);
  await worker.scheduled({ cron: '* * * * *' }, env, context); await Promise.all(tasks.splice(0));
  assert.deepEqual(calls.splice(0).sort(), ['expiry', 'publishing']);
});

test('automatic removal runs independently when new publishing is paused', async () => {
  const calls = [], logs = [], tasks = [];
  const worker = createCmsWorker({
    publishingCenter: {
      async tick() { calls.push('publishing'); },
      async expire() { calls.push('expiry'); throw new Error('private-removal-detail'); },
    },
    logger: { error: message => logs.push(JSON.parse(message)) },
  });
  await worker.scheduled({ cron: '* * * * *' }, { CMS_PUBLISHING_ENABLED: 'false', CMS_EXPIRY_ENABLED: 'true' }, { waitUntil: promise => tasks.push(promise) });
  await Promise.all(tasks);
  assert.deepEqual(calls, ['expiry']);
  assert.deepEqual(logs, [{ event: 'cms_publication_expiry_failed' }]);
  calls.length = 0;
  await worker.scheduled({ cron: '* * * * *' }, {}, { waitUntil: promise => tasks.push(promise) });
  assert.deepEqual(calls, []);
});
