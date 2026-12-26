import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { ADMIN_EMAIL } from '../../../server/cms/auth.mjs';

const { Request } = globalThis;
const origin = 'https://admin.rayanfm.net';
const internal = '/api/internal/broadcast-sync/report';
const admin = '/api/admin/analytics/radio/transfers';
function setup({ signedIn = true, machine = true } = {}) {
  const calls = [], logs = [];
  const worker = createCmsWorker({ authenticate: async () => {
    calls.push('owner'); if (!signedIn) throw new CmsError('sign_in_required', 401); return { email: ADMIN_EMAIL, sub: 'owner' };
  }, broadcastMonitor: {
    async authenticate() { calls.push('machine'); if (!machine) throw new CmsError('broadcast_monitor_auth_invalid', 403); return { runId: '1', attempt: 1 }; },
    async ingest(_env, input, identity) { calls.push({ input, identity }); return { accepted: true }; },
    async read(_env, selected) { calls.push({ selected }); return { source: 'broadcast-sync', latest: null, selected: null, runs: [] }; },
  }, logger: { error: value => logs.push(value) } });
  return { calls, logs, request: (path, options = {}) => worker.fetch(new Request(origin + path, options), {}) };
}
const post = (body = '{}', headers = {}) => ({ method: 'POST', body, headers: { 'Content-Type': 'application/json', ...headers } });

test('machine route authenticates before consuming JSON and never invokes Owner/session authentication', async () => {
  const context = setup();
  const response = await context.request(internal, post('{"version":1}'));
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { accepted: true });
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(context.calls, ['machine', { input: { version: 1 }, identity: { runId: '1', attempt: 1 } }]);
  const denied = setup({ machine: false });
  assert.equal((await denied.request(internal, post('invalid private body'))).status, 403);
  assert.deepEqual(denied.calls, ['machine']); assert.deepEqual(denied.logs, []);
});

test('machine JSON boundary rejects methods, query, encoding, media type and byte limits before ingestion', async () => {
  const context = setup();
  for (const method of ['GET', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) assert.equal((await context.request(internal, { method })).status, 405);
  assert.equal((await context.request(internal + '?runId=1', post())).status, 400);
  for (const [options, status] of [[post('{}', { 'Content-Encoding': 'gzip' }), 415], [post('{}', { 'Content-Type': 'text/plain' }), 415],
    [post('{bad'), 400], [post('"' + 'ع'.repeat(65536) + '"'), 413], [post('{}', { 'Content-Length': String(128 * 1024 + 1) }), 413]]) {
    assert.equal((await context.request(internal, options)).status, status);
  }
  assert.equal(context.calls.some(value => typeof value === 'object'), false);
  assert.deepEqual(context.logs, []);
});

test('private Owner GET supports selected history only after Owner authentication', async () => {
  const context = setup();
  const response = await context.request(admin);
  assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.deepEqual(context.calls, ['owner', { selected: null }]);
  assert.equal((await context.request(admin + '?runId=47272321900&attempt=2')).status, 200);
  assert.deepEqual(context.calls.at(-1), { selected: { runId: '47272321900', attempt: 2 } });
  const denied = setup({ signedIn: false });
  assert.equal((await denied.request(admin)).status, 401); assert.deepEqual(denied.calls, ['owner']);
});

test('public aliases, cross-site access, writes, duplicate/unknown/incomplete history queries never read transfer data', async () => {
  const context = setup();
  for (const path of ['/api/radio/transfers', '/api/public/radio/transfers', admin + '/extra']) assert.equal((await context.request(path)).status, 404);
  for (const headers of [{ Origin: 'https://attacker.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) assert.equal((await context.request(admin, { headers })).status, 403);
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']) assert.equal((await context.request(admin, { method })).status, 405);
  for (const query of ['?runId=1', '?attempt=1', '?runId=1&attempt=1&attempt=2', '?runId=1&attempt=1&secret=private', '?refresh=1']) assert.equal((await context.request(admin + query)).status, 400);
  assert.equal(context.calls.some(value => typeof value === 'object'), false);
});
