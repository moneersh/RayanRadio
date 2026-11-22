import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://admin.rayanfm.net';
const path = '/api/admin/analytics/instagram';
const manager = { email: 'rayanfm90.2@gmail.com', sub: 'verified-manager' };
const configuration = { configured: true, pageId: '160133870515753', accountId: '17841471030277687', graphVersion: 'v27.0' };
const report = { page: { id: configuration.pageId }, account: { id: configuration.accountId, username: 'rayanfm.90.2' }, range: '28d' };

function fixture({ signedIn = true, failure } = {}) {
  const calls = { authenticate: 0, status: 0, reports: [] };
  const env = { testMarker: 'no-database-required' };
  const worker = createCmsWorker({
    authenticate: async () => { calls.authenticate++; if (!signedIn) throw new CmsError('sign_in_required', 401); return manager; },
    storeFactory: () => { throw new Error('Instagram reporting must not access staff storage'); },
    instagramStatus: settings => { assert.equal(settings, env); calls.status++; return configuration; },
    instagramAnalytics: async (settings, options) => { assert.equal(settings, env); calls.reports.push(options); if (failure) throw failure; return { ...report, range: options.range }; },
    logger: { error() {} },
  });
  return { calls, request: (suffix = '', init) => worker.fetch(new Request(origin + path + suffix, init), env),
    fetchPath: pathname => worker.fetch(new Request(origin + pathname), env) };
}

test('Instagram report and setup status authenticate before configuration or any provider request', async () => {
  const context = fixture({ signedIn: false });
  for (const suffix of ['', '/status', '?range=90d', '?url=https://other.example']) {
    const response = await context.request(suffix);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    assert.deepEqual(await response.json(), { error: 'sign_in_required' });
  }
  assert.equal(context.calls.status, 0);
  assert.equal(context.calls.reports.length, 0);
});

test('Instagram setup status is a private same-origin GET without D1, tokens or a provider fetch', async () => {
  const context = fixture();
  const response = await context.request('/status');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), configuration);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(context.calls.status, 1);
  assert.equal(context.calls.reports.length, 0);
  for (const [suffix, init, status] of [
    ['/status?range=7d', undefined, 400], ['/status', { method: 'POST' }, 405],
    ['/status', { headers: { Origin: 'https://rayanfm.net' } }, 403],
    ['/status', { headers: { 'Sec-Fetch-Site': 'cross-site' } }, 403],
  ]) assert.equal((await context.request(suffix, init)).status, status);
  assert.equal(context.calls.status, 1);
});

test('Instagram reports receive only bounded period and refresh options after authentication', async () => {
  const context = fixture();
  for (const [suffix, options] of [
    ['', { range: '28d', refresh: false }], ['?range=7d', { range: '7d', refresh: false }],
    ['?range=90d&refresh=1', { range: '90d', refresh: true }],
  ]) {
    const response = await context.request(suffix, { headers: { Origin: origin } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    assert.deepEqual(context.calls.reports.at(-1), options);
    assert.equal((await response.json()).range, options.range);
  }
  assert.equal(context.calls.authenticate, 3);
  assert.equal(context.calls.status, 0);
});

test('unsupported Instagram query parameters, methods, cross-site requests and aliases cannot reach Meta', async () => {
  const context = fixture();
  for (const suffix of ['?range=365d', '?range=', '?range=7d&range=28d', '?refresh=true', '?refresh=0', '?refresh=1&refresh=1', '?page_id=other', '?url=https://other.example', '?since=2026-01-01']) {
    assert.equal((await context.request(suffix)).status, 400);
  }
  for (const init of [{ method: 'POST' }, { method: 'OPTIONS' }, { method: 'HEAD' }]) assert.equal((await context.request('', init)).status, 405);
  for (const headers of [{ Origin: 'https://other.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) assert.equal((await context.request('', { headers })).status, 403);
  for (const alias of ['/api/analytics/instagram', '/api/instagram', path + '/live']) assert.equal((await context.fetchPath(alias)).status, 404);
  assert.equal(context.calls.reports.length, 0);
  assert.equal(context.calls.status, 0);
});

test('Instagram-grant errors stay separate from CMS sign-in and provider failures remain sanitized', async () => {
  const revoked = fixture({ failure: new CmsError('instagram_analytics_reconnect_required', 401) });
  const denied = await revoked.request();
  assert.equal(denied.status, 401);
  assert.deepEqual(await denied.json(), { error: 'instagram_analytics_reconnect_required' });
  const quota = new CmsError('instagram_analytics_rate_limited', 429);
  quota.retryAfter = 120;
  const limited = await fixture({ failure: quota }).request();
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '120');
  const failed = await fixture({ failure: new Error('private-provider-token-and-response') }).request();
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: 'cms_unavailable' });
});
