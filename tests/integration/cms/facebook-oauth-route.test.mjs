import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { ADMIN_EMAIL, csrfToken } from '../../../server/cms/auth.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://admin.rayanfm.net';
const oauth = '/api/admin/oauth/facebook';
function fixture({ email = ADMIN_EMAIL, signedIn = true, callbackError } = {}) {
  const identity = { email, sub: 'verified-owner', token: 'verified-access-test-only' };
  const env = { CMS_DB: {}, CMS_CSRF_SECRET: 'facebook-route-fixture-at-least-32-characters', META_PAGE_ACCESS_TOKEN: 'legacy-token-test-only' };
  const resolved = { ...env, META_PAGE_ACCESS_TOKEN: 'oauth-page-token-test-only' };
  const calls = { status: 0, start: 0, callback: 0, disconnect: 0, environment: 0, writes: 0, page: [], videos: [] };
  const worker = createCmsWorker({
    authenticate: async () => { if (!signedIn) throw new CmsError('sign_in_required', 401); return identity; },
    facebookOAuth: {
      status: async settings => { assert.equal(settings, env); calls.status++; return { configured: true, connected: true, source: 'oauth' }; },
      start: async (settings, actor) => { assert.equal(settings, env); assert.equal(actor, identity); calls.start++; return { authorizationUrl: 'https://www.facebook.com/v27.0/dialog/oauth?state=fixture', cookie: '__Host-rayan-facebook-oauth=fixture; Path=/; HttpOnly; Secure; SameSite=Lax' }; },
      callback: async (settings, actor) => { assert.equal(settings, env); assert.equal(actor, identity); calls.callback++; if (callbackError) throw callbackError; },
      disconnect: async settings => { assert.equal(settings, env); calls.disconnect++; return { connected: false }; },
      environment: async settings => { assert.equal(settings, env); calls.environment++; return resolved; },
    },
    facebookFinancialAccess: { read: async () => ({ visibility: 'owner_only', canViewFinancials: true, canManage: true }) },
    facebookStatus: settings => { assert.equal(settings, resolved); return { configured: true }; },
    facebookAnalytics: async (settings, options) => { assert.equal(settings, resolved); calls.page.push(options); return { range: options.range }; },
    facebookVideos: async (settings, options) => { assert.equal(settings, resolved); calls.videos.push(options); return { items: [] }; },
    storeFactory: () => ({ consumeWriteRate: async () => { calls.writes++; } }),
    logger: { error() {} },
  });
  const request = (path, init) => worker.fetch(new Request(origin + path, init), env);
  const mutation = async (path, method, body, withCsrf = true) => request(path, { method, headers: {
    Origin: origin, 'Content-Type': 'application/json', ...(withCsrf ? { 'X-CSRF-Token': await csrfToken(identity, env) } : {}),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { env, calls, request, mutation };
}

test('all Facebook OAuth endpoints require the exact verified owner before storage or provider access', async () => {
  for (const settings of [{ signedIn: false }, { email: 'other@example.test' }]) {
    const f = fixture(settings);
    for (const path of ['/status', '/callback?state=test&code=private-code']) {
      assert.equal((await f.request(oauth + path)).status, settings.signedIn === false ? 401 : 403);
    }
    for (const [path, method, body] of [['/connect', 'POST', {}], ['/connection', 'DELETE', undefined]]) {
      assert.equal((await f.mutation(oauth + path, method, body)).status, settings.signedIn === false ? 401 : 403);
    }
    assert.equal(f.calls.status + f.calls.start + f.calls.callback + f.calls.disconnect + f.calls.writes, 0);
  }
});

test('connection start and disconnect require same-origin CSRF and bounded mutation bodies', async () => {
  const f = fixture();
  assert.equal((await f.mutation(oauth + '/connect', 'POST', {}, false)).status, 403);
  assert.equal((await f.mutation(oauth + '/connection', 'DELETE', undefined, false)).status, 403);
  assert.equal((await f.mutation(oauth + '/connect', 'POST', { pageId: 'other' })).status, 400);
  assert.equal((await f.mutation(oauth + '/connection', 'DELETE', {})).status, 400);
  assert.equal(f.calls.start + f.calls.disconnect + f.calls.writes, 0);
  const start = await f.mutation(oauth + '/connect', 'POST', {});
  assert.equal(start.status, 200);
  assert.match(start.headers.get('Set-Cookie'), /HttpOnly; Secure; SameSite=Lax/);
  assert.equal(start.headers.get('Cache-Control'), 'private, no-store');
  assert.match((await start.json()).authorizationUrl, /^https:\/\/www\.facebook\.com\/v27\.0\/dialog\/oauth/);
  assert.equal((await f.mutation(oauth + '/connection', 'DELETE')).status, 200);
  assert.equal(f.calls.start, 1); assert.equal(f.calls.disconnect, 1); assert.equal(f.calls.writes, 2);
});

test('OAuth metadata is private and cross-site or unexpected requests cannot reach connection helpers', async () => {
  const f = fixture();
  const response = await f.request(oauth + '/status');
  assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  for (const [path, init, status] of [
    ['/status?token=private', undefined, 400], ['/status', { method: 'POST' }, 405],
    ['/status', { headers: { Origin: 'https://www.facebook.com' } }, 403],
    ['/status', { headers: { 'Sec-Fetch-Site': 'cross-site' } }, 403], ['/unknown', undefined, 404],
  ]) assert.equal((await f.request(oauth + path, init)).status, status);
  assert.equal(f.calls.status, 1);
});

test('Facebook callbacks use state-bound helper and fixed redirects without reflecting provider messages or codes', async () => {
  for (const [error, reason] of [[null, null], [new CmsError('facebook_analytics_scope_required', 403), 'scope_required'],
    [new CmsError('facebook_oauth_profile_mismatch', 403), 'profile_mismatch'], [new Error('private-provider-token'), 'connection_failed']]) {
    const f = fixture({ callbackError: error });
    const response = await f.request(oauth + '/callback?state=fixture&code=private-code', { headers: { Origin: 'https://www.facebook.com', 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
    assert.match(response.headers.get('Set-Cookie'), /Max-Age=0/);
    assert.equal(response.headers.get('Location'), reason ? `/?facebook=error&reason=${reason}#/analytics/facebook` : '/?facebook=connected#/analytics/facebook');
    assert.equal(JSON.stringify([...response.headers]).includes('private-'), false);
    assert.equal(f.calls.callback, 1);
  }
});

test('Page and paginated video reads use the analytics credential projection without modifying the legacy secret', async () => {
  const f = fixture();
  assert.equal((await f.request('/api/admin/analytics/facebook/status')).status, 200);
  assert.equal((await f.request('/api/admin/analytics/facebook?range=7d')).status, 200);
  assert.equal((await f.request('/api/admin/analytics/facebook/videos?range=90d&cursor=SAFE_2%3D&refresh=1')).status, 200);
  assert.deepEqual(f.calls.page, [{ range: '7d', refresh: false }]);
  assert.deepEqual(f.calls.videos, [{ range: '90d', refresh: true, cursor: 'SAFE_2=' }]);
  assert.equal(f.env.META_PAGE_ACCESS_TOKEN, 'legacy-token-test-only');
  for (const query of ['cursor=', 'cursor=https://evil.example', 'cursor=A&cursor=B', 'page_id=other', 'range=7d&range=28d', 'refresh=0']) {
    assert.equal((await f.request('/api/admin/analytics/facebook/videos?' + query)).status, 400);
  }
  assert.equal(f.calls.videos.length, 1);
});
