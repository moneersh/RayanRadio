import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://admin.rayanfm.net';
const manager = { email: 'rayanfm90.2@gmail.com', sub: 'approved-manager', token: 'private-access-assertion' };
const env = { GA4_PROPERTY_ID: '565274094', GA4_WEB_STREAM_ID: '16381416016', GA4_SERVICE_ACCOUNT_JSON: 'private-service-account-fixture' };
const url = '/api/admin/analytics/website';

function setup(implementation) {
  const calls = [];
  const worker = createCmsWorker({
    authenticate: async () => manager,
    storeFactory: () => { throw new Error('Analytics must not use the staff database'); },
    websiteAnalytics: async (configuration, options) => {
      calls.push({ configuration, options });
      return implementation ? implementation() : { range: options.range, summary: { activeUsers: 17 } };
    },
    logger: { error() {} },
  });
  const request = (path = url, options = {}) => worker.fetch(new Request(origin + path, options), env);
  return { worker, calls, request };
}

test('the private analytics route authorizes first, needs no D1 binding, and returns only the report', async () => {
  const context = setup();
  const response = await context.request();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  const body = await response.text();
  assert.deepEqual(JSON.parse(body), { range: '28d', summary: { activeUsers: 17 } });
  assert.equal(body.includes('private-'), false);
  assert.deepEqual(context.calls[0].options, { range: '28d', refresh: false, identity: { email: manager.email, sub: manager.sub } });

  for (const range of ['7d', '28d', '90d']) assert.equal((await context.request(`${url}?range=${range}&refresh=1`)).status, 200);
  assert.ok(context.calls.slice(1).every(call => call.options.refresh));
});

test('query, method and origin validation prevent unsupported requests from reaching Google', async () => {
  const context = setup();
  for (const suffix of ['?range=1d', '?range=', '?range=7d&range=90d', '?refresh=0', '?refresh=1&refresh=1', '?property=another', '?range=7d&url=https://untrusted.example']) {
    assert.equal((await context.request(url + suffix)).status, 400, suffix);
  }
  for (const headers of [{ Origin: 'https://untrusted.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await context.request(url, { headers })).status, 403);
  }
  assert.equal((await context.request(url, { method: 'POST' })).status, 405);
  assert.equal((await context.request('/api/analytics/website')).status, 404);
  assert.equal(context.calls.length, 0);
});

test('anonymous analytics requests are rejected before configuration or report access', async () => {
  let calls = 0;
  const worker = createCmsWorker({
    authenticate: async () => { throw new CmsError('sign_in_required', 401); },
    websiteAnalytics: async () => { calls++; },
  });
  const response = await worker.fetch(new Request(origin + url), {});
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'sign_in_required' });
  assert.equal(calls, 0);
});

test('quota errors preserve a bounded Retry-After without leaking upstream details', async () => {
  const context = setup(() => {
    const error = new CmsError('analytics_rate_limited', 429);
    error.retryAfter = 60;
    throw error;
  });
  const response = await context.request();
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '60');
  assert.deepEqual(await response.json(), { error: 'analytics_rate_limited' });
});
