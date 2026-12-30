import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { csrfToken } from '../../../server/cms/auth.mjs';
import { clearYouTubeCookie } from '../../../server/cms/youtube-oauth.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://admin.rayanfm.net';
const paths = {
  status: '/api/admin/oauth/youtube/status', connect: '/api/admin/oauth/youtube/connect',
  callback: '/api/admin/oauth/youtube/callback', report: '/api/admin/analytics/youtube',
  live: '/api/admin/analytics/youtube/live',
};
const manager = { email: 'rayanfm90.2@gmail.com', sub: 'verified-manager-sub', token: 'private-access-session-assertion' };
const privateConnection = {
  accessToken: 'private-youtube-access-token', refreshToken: 'private-youtube-refresh-fixture',
  scopes: ['read-only-fixture'], channelId: 'UCjCoA6w1QXUVmUfTqhPt8Yw', cacheIdentity: 'private-credential-fingerprint',
};

async function setup({ signedIn = true, failAt, failure, database = true, callback } = {}) {
  const env = { CMS_CSRF_SECRET: 'cms-route-test-secret-longer-than-thirty-two-characters', ...(database ? { CMS_DB: {} } : {}) };
  const events = [];
  const logs = [];
  const calls = [];
  const invoke = (name, args) => {
    events.push(name);
    calls.push({ name, args });
    if (failAt === name) throw failure;
  };
  const status = { configured: true, connected: true, channel: { id: privateConnection.channelId, title: 'Rayan FM' }, scopes: [], monetary: false, connectedAt: '2026-11-22T12:00:00.000Z' };
  const cookie = '__Host-rayan-youtube-oauth=browser-bound-test-only-state; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600';
  const authorizationUrl = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=public-client-id&state=public-one-use-state';
  const live = { status: 'available', reason: null, streams: [], generatedAt: '2026-11-22T12:00:00.000Z' };
  const worker = createCmsWorker({
    authenticate: async (request, configuration) => {
      invoke('authenticate', { request, configuration });
      if (!signedIn) throw new CmsError('sign_in_required', 401);
      return manager;
    },
    storeFactory: configuration => {
      assert.equal(configuration, env);
      return { async consumeWriteRate(email) { invoke('rateLimit', { email }); } };
    },
    youtubeOAuth: {
      async disconnect(configuration) { invoke('disconnect', { configuration }); return { connected: false, removed: true, revoked: true }; },
      async status(configuration) { invoke('status', { configuration }); return status; },
      async start(configuration, identity, options) { invoke('start', { configuration, identity, options }); return { authorizationUrl, cookie }; },
      async callback(configuration, identity, request) {
        invoke('callback', { configuration, identity, request });
        if (callback) return callback(configuration, identity, request);
        return { connected: true };
      },
      async connection(configuration) { invoke('connection', { configuration }); return privateConnection; },
    },
    youtubeAnalytics: async (configuration, options) => {
      invoke('report', { configuration, options });
      return { range: options.range, summary: { views: 12 }, channelId: privateConnection.channelId };
    },
    youtubeLive: async (configuration, options) => { invoke('live', { configuration, options }); return live; },
    logger: { error(value) { logs.push(value); } },
  });
  const csrf = await csrfToken(manager, env);
  const request = (path, options = {}) => worker.fetch(new Request(origin + path, options), env);
  const connect = (body = { monetary: false }, headers = {}) => request(paths.connect, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, ...headers }, body: JSON.stringify(body),
  });
  return { env, events, logs, calls, status, cookie, authorizationUrl, live, csrf, request, connect };
}

test('every YouTube route authenticates before configuration, credential access or provider helpers', async () => {
  const context = await setup({ signedIn: false });
  for (const [path, method] of [
    [paths.status, 'GET'], [paths.connect, 'POST'], [paths.callback + '?state=secret-state&code=secret-code', 'GET'],
    [paths.report, 'GET'], [paths.live, 'GET'],
  ]) {
    const response = await context.request(path, { method, headers: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'sign_in_required' });
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  }
  assert.deepEqual(context.events, Array(5).fill('authenticate'));
});

test('OAuth status is a private same-origin GET and does not refresh credentials or use D1 in the route', async () => {
  const context = await setup({ database: false });
  const response = await context.request(paths.status);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), context.status);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.deepEqual(context.events, ['authenticate', 'status']);
  for (const [path, options, expected] of [
    [paths.status + '?channel=other', {}, 400],
    [paths.status, { method: 'POST' }, 405],
    [paths.status, { headers: { Origin: 'https://untrusted.example' } }, 403],
    [paths.status, { headers: { 'Sec-Fetch-Site': 'cross-site' } }, 403],
  ]) assert.equal((await context.request(path, options)).status, expected);
  assert.equal(context.calls.filter(call => call.name === 'status').length, 1);
});

test('connect POST verifies real CSRF, strict monetary boolean, authenticated identity and rate limit before returning only authorization URL', async () => {
  const context = await setup();
  for (const monetary of [false, true]) {
    const response = await context.connect({ monetary });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { authorizationUrl: context.authorizationUrl });
    assert.equal(response.headers.get('Set-Cookie'), context.cookie);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  }
  assert.deepEqual(context.events, ['authenticate', 'rateLimit', 'start', 'authenticate', 'rateLimit', 'start']);
  const starts = context.calls.filter(call => call.name === 'start');
  assert.equal(starts[0].args.identity, manager);
  assert.equal(starts[0].args.configuration, context.env);
  assert.deepEqual(starts.map(call => call.args.options), [{ monetary: false }, { monetary: true }]);
  assert.ok(context.calls.filter(call => call.name === 'rateLimit').every(call => call.args.email === manager.email));
});

test('connect rejects missing CSRF, cross-site requests, non-JSON and unsupported bodies before OAuth starts', async () => {
  const context = await setup();
  for (const body of [{}, null, [], true, { monetary: 'true' }, { monetary: 1 }, { monetary: null }, { monetary: true, redirect_uri: 'https://evil.example' }]) {
    assert.equal((await context.connect(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await context.connect({ monetary: true }, { 'X-CSRF-Token': '' })).status, 403);
  assert.equal((await context.connect({ monetary: true }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await context.connect({ monetary: true }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await context.connect({ monetary: true }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await context.connect({ monetary: true }, { 'Content-Encoding': 'gzip' })).status, 415);
  assert.equal((await context.connect({ monetary: true }, { 'Content-Length': '20000' })).status, 413);
  assert.equal((await context.request(paths.connect, { method: 'POST', headers: {
    'Content-Type': 'application/json', 'X-CSRF-Token': context.csrf,
  }, body: '{"monetary":false}' })).status, 403, 'Connect mutations require an exact Origin, even with a CSRF token');
  assert.equal((await context.request(paths.connect + '?monetary=true', { method: 'POST' })).status, 400);
  assert.equal((await context.request(paths.connect)).status, 405);
  assert.equal((await context.request(paths.connect, { method: 'POST', headers: {
    Origin: origin, 'X-CSRF-Token': context.csrf, 'Content-Type': 'application/json',
  }, body: '{broken' })).status, 400);
  assert.equal(context.calls.filter(call => ['start', 'rateLimit'].includes(call.name)).length, 0);
  const missingStorage = await setup({ database: false });
  assert.equal((await missingStorage.connect()).status, 503);
  assert.equal(missingStorage.calls.filter(call => call.name === 'start').length, 0);
});

test('historical reports receive validated default/range/refresh options and only the server-side connection', async () => {
  const context = await setup({ database: false });
  const first = await context.request(paths.report);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(first.headers.get('Access-Control-Allow-Origin'), null);
  const visible = await first.text();
  assert.equal(visible.includes('private-'), false);
  assert.deepEqual(context.events, ['authenticate', 'connection', 'report']);
  assert.deepEqual(context.calls.find(call => call.name === 'report').args.options, { range: '28d', refresh: false, connection: privateConnection });
  for (const range of ['7d', '28d', '90d']) assert.equal((await context.request(paths.report + `?range=${range}&refresh=1`)).status, 200);
  assert.deepEqual(context.calls.filter(call => call.name === 'report').map(call => [call.args.options.range, call.args.options.refresh]), [
    ['28d', false], ['7d', true], ['28d', true], ['90d', true],
  ]);
});

test('invalid report bounds, methods, origins and public aliases never reach the YouTube connection', async () => {
  const context = await setup();
  for (const query of ['?range=1d', '?range=', '?range=__proto__', '?range=7d&range=90d', '?refresh=0', '?refresh=true', '?refresh=1&refresh=1', '?channelId=other', '?url=https://evil.example']) {
    assert.equal((await context.request(paths.report + query)).status, 400, query);
  }
  for (const options of [{ method: 'POST' }, { method: 'HEAD' }, { method: 'OPTIONS' }]) assert.equal((await context.request(paths.report, options)).status, 405);
  for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) assert.equal((await context.request(paths.report, { headers })).status, 403);
  for (const path of ['/api/analytics/youtube', '/api/oauth/youtube/status', '/api/youtube/analytics']) assert.equal((await context.request(path)).status, 404);
  assert.equal(context.calls.filter(call => ['connection', 'report'].includes(call.name)).length, 0);
});

test('live monitoring is an independent private GET with no accepted query parameters', async () => {
  const context = await setup({ database: false });
  const response = await context.request(paths.live);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await response.json(), context.live);
  assert.deepEqual(context.events, ['authenticate', 'connection', 'live']);
  assert.deepEqual(context.calls.find(call => call.name === 'live').args.options, { connection: privateConnection });
  for (const query of ['?refresh=1', '?range=7d', '?channelId=other', '?url=https://evil.example']) assert.equal((await context.request(paths.live + query)).status, 400);
  assert.equal((await context.request(paths.live, { method: 'POST' })).status, 405);
  assert.equal((await context.request(paths.live, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal(context.calls.filter(call => call.name === 'connection').length, 1);
  assert.equal(context.calls.filter(call => call.name === 'report').length, 0);
});

test('Google cross-site callback remains authenticated and delegates browser/state binding with the exact verified identity', async () => {
  const context = await setup({ callback(_env, identity, request) {
    assert.equal(identity, manager);
    assert.equal(new URL(request.url).searchParams.get('state'), 'one-use-fixture-state');
    assert.equal(request.headers.get('Cookie'), '__Host-rayan-youtube-oauth=browser-bound-fixture');
    assert.equal(request.headers.get('Origin'), 'https://accounts.google.com');
    assert.equal(request.headers.get('Sec-Fetch-Site'), 'cross-site');
  } });
  const response = await context.request(paths.callback + '?code=private-callback-code&state=one-use-fixture-state&redirect_uri=https://evil.example', { headers: {
    Origin: 'https://accounts.google.com', 'Sec-Fetch-Site': 'cross-site', Cookie: '__Host-rayan-youtube-oauth=browser-bound-fixture',
  } });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('Location'), '/?youtube=connected#/analytics/youtube');
  assert.equal(response.headers.get('Set-Cookie'), clearYouTubeCookie);
  assert.match(response.headers.get('Set-Cookie'), /Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=0/);
  assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(await response.text(), '');
  assert.deepEqual(context.events, ['authenticate', 'callback']);
  assert.equal(context.calls.find(call => call.name === 'callback').args.identity.sub, manager.sub);
  assert.equal((await context.request(paths.callback, { method: 'POST' })).status, 405);
  assert.equal(context.calls.filter(call => call.name === 'callback').length, 1);
});

test('callback failures use a fixed safe redirect reason and never reflect codes, tokens, errors or external return URLs', async () => {
  const expected = new Map([
    ['youtube_oauth_denied', 'denied'], ['youtube_oauth_state_invalid', 'state_invalid'],
    ['youtube_analytics_channel_mismatch', 'channel_mismatch'], ['youtube_analytics_scope_required', 'scope_required'],
    ['youtube_oauth_offline_access_required', 'offline_access_required'],
    ['youtube_analytics_reconnect_required', 'connection_failed'],
    ['https://evil.example/?token=private-upstream-secret', 'connection_failed'],
  ]);
  for (const [code, reason] of expected) {
    const context = await setup({ failAt: 'callback', failure: new CmsError(code, 400) });
    const response = await context.request(paths.callback + '?code=private-google-code&state=private-browser-state&next=https://evil.example');
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('Location'), `/?youtube=error&reason=${reason}#/analytics/youtube`);
    assert.equal(response.headers.get('Set-Cookie'), clearYouTubeCookie);
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
    const visible = JSON.stringify([...response.headers]) + await response.text();
    assert.equal(visible.includes('private-'), false);
    assert.equal(visible.includes('evil.example'), false);
  }
});

test('safe provider errors remain distinct from CMS authentication errors and unexpected errors stay sanitized', async () => {
  const quota = new CmsError('youtube_analytics_rate_limited', 429);
  quota.retryAfter = 90;
  for (const [failure, status, code] of [
    [new CmsError('youtube_analytics_reconnect_required', 401), 401, 'youtube_analytics_reconnect_required'],
    [new CmsError('youtube_analytics_scope_required', 403), 403, 'youtube_analytics_scope_required'],
    [quota, 429, 'youtube_analytics_rate_limited'],
    [new Error('private-google-token-and-provider-body'), 503, 'cms_unavailable'],
  ]) {
    const context = await setup({ failAt: 'connection', failure });
    const response = await context.request(paths.report);
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: code });
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    if (status === 429) assert.equal(response.headers.get('Retry-After'), '90');
    assert.equal(context.calls.filter(call => call.name === 'report').length, 0);
    assert.equal(context.logs.join('').includes('private-'), false);
  }
});

test('disconnect is an authenticated same-origin DELETE with CSRF and rate limiting', async () => {
  const f = await setup();
  const url = '/api/admin/oauth/youtube/connection';
  assert.equal((await f.request(url, { method: 'DELETE', headers: { Origin: origin } })).status, 403);
  assert.equal((await f.request(url, { method: 'DELETE', headers: { Origin: 'https://evil.example', 'X-CSRF-Token': f.csrf } })).status, 403);
  const response = await f.request(url, { method: 'DELETE', headers: { Origin: origin, 'X-CSRF-Token': f.csrf } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { connected: false, removed: true, revoked: true });
  assert.equal(response.headers.get('Set-Cookie'), clearYouTubeCookie);
  assert.equal(f.events.filter(value => value === 'disconnect').length, 1);
  const signedOut = await setup({ signedIn: false });
  assert.equal((await signedOut.request(url, { method: 'DELETE' })).status, 401);
});
