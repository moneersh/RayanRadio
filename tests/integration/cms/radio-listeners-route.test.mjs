import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://admin.rayanfm.net';
const path = '/api/admin/analytics/radio/listeners';
const { Request } = globalThis;
const snapshot = {
  availability: 'available', reason: null, source: 'mediacp', updatedAt: '2026-11-22T18:00:00.000Z', stale: false,
  totalListeners: 1, countries: [{ code: 'SY', name: 'Syria', listeners: 1 }], platforms: [{ key: 'vlc', name: 'VLC', listeners: 1 }],
  devices: [], unknownCountryListeners: 0, unknownPlatformListeners: 0, unknownDeviceListeners: 1,
};

function setup({ signedIn = true } = {}) {
  const calls = { auth: 0, listeners: 0, summary: 0 };
  const contexts = [];
  const env = { MEDIACP_API_KEY: 'never-return-this-secret' };
  const worker = createCmsWorker({
    authenticate: async () => {
      calls.auth++;
      if (!signedIn) throw new CmsError('sign_in_required', 401);
      return { email: 'rayanfm90.2@gmail.com', sub: 'manager' };
    },
    storeFactory: () => { throw new Error('Listener reporting must not use D1'); },
    radioListeners: async (received, context) => { calls.listeners++; assert.equal(received, env); contexts.push(context); return snapshot; },
    radioStatus: async () => { calls.summary++; return { station: 'Rayan FM', currentListeners: 1 }; },
    logger: { error() {} },
  });
  return { calls, contexts, request: (route = path, options = {}, context) => worker.fetch(new Request(origin + route, options), env, context) };
}

test('listener reports authenticate before reading configuration and remain private, same-origin and independent of D1', async () => {
  const anonymous = setup({ signedIn: false });
  assert.equal((await anonymous.request()).status, 401);
  assert.equal(anonymous.calls.listeners, 0);
  const signedIn = setup();
  const response = await signedIn.request();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.deepEqual(await response.json(), snapshot);
  assert.equal(signedIn.calls.listeners, 1);
  assert.equal(signedIn.calls.summary, 0);
});

test('authenticated listener reports forward their current HTTP execution context', async () => {
  const { request, contexts } = setup();
  const context = { waitUntil() {} };
  assert.equal((await request(path, {}, context)).status, 200);
  assert.equal(contexts[0], context);
});

test('unsupported listener methods, queries, cross-site requests and public aliases cannot reach MediaCP', async () => {
  const { request, calls } = setup();
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'HEAD']) assert.equal((await request(path, { method })).status, 405);
  for (const query of ['?page=2', '?refresh=1', '?url=https://evil.example', '?auth=secret']) assert.equal((await request(path + query)).status, 400);
  for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) assert.equal((await request(path, { headers })).status, 403);
  for (const alias of ['/api/radio/listeners', '/api/public/radio/listeners', '/api/admin/analytics/radio/listeners/extra']) assert.equal((await request(alias)).status, 404);
  assert.equal(calls.listeners, 0);
  const summary = await request('/api/admin/analytics/radio');
  assert.equal(summary.status, 200);
  assert.equal(calls.summary, 1);
  assert.equal(calls.listeners, 0);
});

test('a missing MediaCP secret yields an actionable unavailable report without contacting external services', async () => {
  const worker = createCmsWorker({
    authenticate: async () => ({ email: 'rayanfm90.2@gmail.com', sub: 'manager' }),
    storeFactory: () => { throw new Error('No database access'); },
  });
  const response = await worker.fetch(new Request(origin + path), {});
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(report.availability, 'not_configured');
  assert.equal(report.reason, 'api_key_required');
  assert.equal(report.totalListeners, null);
  assert.deepEqual(report.countries, []);
});
