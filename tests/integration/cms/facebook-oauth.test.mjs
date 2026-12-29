import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createFacebookOAuth, FACEBOOK_REDIRECT_URI, clearFacebookCookie } from '../../../server/cms/facebook-oauth.mjs';

const manager = { sub: 'verified-owner', email: 'rayanfm90.2@gmail.com' };
const baseScopes = ['pages_show_list', 'pages_read_engagement', 'read_insights'];
const allScopes = [...baseScopes, 'pages_manage_engagement'];
const errorCode = code => error => error.code === code;
const response = body => Response.json(body);

function fixture(overrides = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0032_facebook_oauth.sql', import.meta.url), 'utf8'));
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    async first() { return sqlite.prepare(sql).get(...args) || null; },
    async run() { return { meta: { changes: sqlite.prepare(sql).run(...args).changes } }; },
  });
  const db = { prepare: sql => statement(sql), async batch(items) {
    sqlite.exec('BEGIN');
    try { const results = []; for (const item of items) results.push(await item.run()); sqlite.exec('COMMIT'); return results; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  } };
  const env = { CMS_DB: db, CMS_OAUTH_ENCRYPTION_KEY: 'A'.repeat(43), META_APP_ID: '123456789', META_APP_SECRET: 'app-secret-test-only',
    META_LOGIN_CONFIG_ID: '123456780', META_OWNER_USER_ID: '111111111', META_PAGE_ID: '222222222', META_GRAPH_VERSION: 'v27.0',
    META_PAGE_ACCESS_TOKEN: 'legacy-page-token-test-only' };
  const clock = { value: Date.parse('2026-12-30T01:00:00Z') };
  const calls = [], logs = [];
  const codeToken = { access_token: 'short-user-token-test-only', token_type: 'bearer', expires_in: 3600, data_access_expires_in: 90 * 86400 };
  const longToken = { access_token: 'long-user-token-test-only', token_type: 'bearer', expires_in: 60 * 86400 };
  const provider = { profile: { id: env.META_OWNER_USER_ID }, permissions: { data: allScopes.map(permission => ({ permission, status: 'granted' })) },
    accounts: { data: [] }, page: { id: env.META_PAGE_ID, name: 'Rayan FM 90.2', access_token: 'oauth-page-token-test-only' },
    pageIdentity: { id: env.META_PAGE_ID } };
  const client = createFacebookOAuth({ now: () => clock.value, logger: { error: value => logs.push(value) }, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (overrides.fetchImpl) {
      const result = await overrides.fetchImpl(url, options);
      if (result !== undefined) return result;
    }
    const target = new URL(url);
    assert.equal(target.origin, 'https://graph.facebook.com');
    const path = target.pathname.replace('/v27.0/', '');
    if (path === 'oauth/access_token') return response(new URLSearchParams(options.body).get('grant_type') === 'fb_exchange_token' ? longToken : codeToken);
    if (path === 'me' && options.headers.Authorization === `Bearer ${provider.page.access_token}`) return response(provider.pageIdentity);
    if (path === 'me') return response(provider.profile);
    if (path === 'me/permissions') return response(provider.permissions);
    if (path === 'me/accounts') return response(provider.accounts);
    if (path === env.META_PAGE_ID) return response(provider.page);
    throw new Error('Unexpected network target');
  } });
  const begin = async () => {
    const flow = await client.start(env, manager);
    const authorization = new URL(flow.authorizationUrl);
    const request = (changes = {}, cookie = flow.cookie.split(';')[0]) => {
      const url = new URL(FACEBOOK_REDIRECT_URI);
      for (const [key, value] of Object.entries({ state: authorization.searchParams.get('state'), code: 'authorization-code-test-only', ...changes })) {
        if (value !== null) url.searchParams.set(key, value);
      }
      return new Request(url, { headers: { Cookie: cookie } });
    };
    const callback = (changes = {}, identity = manager, cookie) => client.callback(env, identity, request(changes, cookie));
    return { ...flow, authorization, request, callback };
  };
  return { env, sqlite, clock, calls, logs, provider, codeToken, longToken, client, begin,
    row: () => sqlite.prepare('SELECT * FROM cms_facebook_oauth_connections WHERE id=1').get() };
}

test('unconfigured Facebook status never claims that a legacy token was verified', async () => {
  const client = createFacebookOAuth();
  const legacy = { META_PAGE_ACCESS_TOKEN: 'server-page-token-test-only' };
  assert.deepEqual(await client.status(legacy), { configured: false, connected: false, page: null, profileId: null, scopes: [], videoInsights: false,
    connectedAt: null, expiresAt: null, source: 'server_token' });
  assert.equal(await client.environment(legacy), legacy);
  assert.equal((await client.status({})).source, 'none');
  const context = fixture();
  assert.equal((await context.client.status(context.env)).configured, true);
  assert.equal((await context.client.status(context.env)).connected, false);
  assert.equal(await context.client.environment(context.env), context.env);
});

test('only the exact owner can start, finish, or disconnect a Facebook grant', async () => {
  const context = fixture();
  const flow = await context.begin();
  for (const identity of [{ ...manager, email: 'viewer@example.test' }, { ...manager, email: 'RAYANFM90.2@gmail.com' }, { email: manager.email }]) {
    await assert.rejects(context.client.start(context.env, identity), errorCode('access_denied'));
    await assert.rejects(flow.callback({}, identity), errorCode('access_denied'));
    await assert.rejects(context.client.disconnect(context.env, identity), errorCode('access_denied'));
  }
  assert.equal(context.calls.length, 0);
  assert.equal(context.row(), undefined);
});

test('authorization uses the fixed business login configuration and hashed owner/browser state', async () => {
  const context = fixture();
  const flow = await context.begin();
  assert.equal(flow.authorization.origin + flow.authorization.pathname, 'https://www.facebook.com/v27.0/dialog/oauth');
  assert.equal(flow.authorization.searchParams.get('client_id'), context.env.META_APP_ID);
  assert.equal(flow.authorization.searchParams.get('config_id'), context.env.META_LOGIN_CONFIG_ID);
  assert.equal(flow.authorization.searchParams.get('redirect_uri'), FACEBOOK_REDIRECT_URI);
  assert.equal(flow.authorization.searchParams.get('response_type'), 'code');
  assert.equal(flow.authorization.searchParams.has('scope'), false);
  assert.equal(flow.authorization.href.includes(context.env.META_APP_SECRET), false);
  assert.match(flow.cookie, /Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600/);
  assert.match(clearFacebookCookie, /Max-Age=0$/);
  const saved = context.sqlite.prepare('SELECT * FROM cms_facebook_oauth_states').get();
  assert.notEqual(saved.state_hash, flow.authorization.searchParams.get('state'));
  assert.notEqual(saved.browser_hash, flow.cookie.split(';')[0].split('=')[1]);
  assert.equal(saved.owner_sub, manager.sub);
  assert.equal(saved.expires_at, context.clock.value + 600000);
  assert.equal(JSON.stringify(saved).includes('app-secret-test-only'), false);
  await context.begin();
  assert.equal(context.sqlite.prepare('SELECT COUNT(*) AS count FROM cms_facebook_oauth_states').get().count, 1);
});

test('state is bound to owner subject, browser, expiry, configuration, and a single callback', async () => {
  const context = fixture();
  const flow = await context.begin();
  await assert.rejects(flow.callback({}, { ...manager, sub: 'another-session-subject' }), errorCode('facebook_oauth_state_invalid'));
  await assert.rejects(flow.callback({}, manager, '__Host-rayan-facebook-oauth=' + 'B'.repeat(43)), errorCode('facebook_oauth_state_invalid'));
  await assert.rejects(flow.callback({}, manager, flow.cookie.split(';')[0] + '; ' + flow.cookie.split(';')[0]), errorCode('facebook_oauth_state_invalid'));
  assert.equal(context.calls.length, 0);
  await flow.callback();
  const count = context.calls.length;
  await assert.rejects(flow.callback(), errorCode('facebook_oauth_state_invalid'));
  assert.equal(context.calls.length, count);
  const expired = await context.begin();
  context.clock.value += 600000;
  await assert.rejects(expired.callback(), errorCode('facebook_oauth_state_invalid'));
  const changed = await context.begin();
  context.env.META_LOGIN_CONFIG_ID = '123456781';
  await assert.rejects(changed.callback(), errorCode('facebook_oauth_state_invalid'));
  assert.equal(context.calls.length, count);
});

test('duplicated callback parameters, denied consent, and invalid codes cannot reach Meta', async () => {
  const context = fixture();
  const flow = await context.begin();
  for (const key of ['code', 'state', 'error']) {
    const request = flow.request();
    const url = new URL(request.url);
    url.searchParams.append(key, 'duplicate-test-only');
    if (key === 'error') url.searchParams.append(key, 'second-test-only');
    await assert.rejects(context.client.callback(context.env, manager, new Request(url, { headers: request.headers })), errorCode('facebook_oauth_callback_invalid'));
  }
  await assert.rejects(flow.callback({ error: 'access_denied', code: null }), errorCode('facebook_oauth_denied'));
  await assert.rejects(flow.callback(), errorCode('facebook_oauth_state_invalid'));
  await assert.rejects((await context.begin()).callback({ code: 'bad code' }), errorCode('facebook_oauth_code_invalid'));
  assert.equal(context.calls.length, 0);
});

test('only the verified Page token is encrypted; secrets never enter URLs, status, or logs', async () => {
  const context = fixture();
  await (await context.begin()).callback();
  const row = context.row();
  assert.match(row.page_token_encrypted, /^v1\./);
  assert.equal(row.profile_id, context.env.META_OWNER_USER_ID);
  assert.equal(row.app_id, context.env.META_APP_ID);
  assert.equal(row.token_expires_at, context.clock.value + 60 * 86400000);
  assert.equal(row.data_access_expires_at, context.clock.value + 90 * 86400000);
  const status = await context.client.status(context.env);
  assert.equal(status.connected, true);
  assert.equal(status.source, 'oauth');
  assert.equal(status.videoInsights, true);
  assert.deepEqual(status.page, { id: context.env.META_PAGE_ID, name: 'Rayan FM 90.2' });
  assert.deepEqual(status.scopes, allScopes);
  const resolved = await context.client.environment(context.env);
  assert.notEqual(resolved, context.env);
  assert.equal(resolved.META_PAGE_ACCESS_TOKEN, context.provider.page.access_token);
  assert.equal(context.env.META_PAGE_ACCESS_TOKEN, 'legacy-page-token-test-only');
  assert.deepEqual({ ...resolved, META_PAGE_ACCESS_TOKEN: undefined }, { ...context.env, META_PAGE_ACCESS_TOKEN: undefined });
  for (const secret of [context.codeToken.access_token, context.longToken.access_token, context.provider.page.access_token, context.env.META_APP_SECRET, 'authorization-code-test-only']) {
    assert.equal(JSON.stringify({ row, status, logs: context.logs }).includes(secret), false);
    assert.equal(context.calls.some(call => call.url.includes(secret)), false);
  }
  const exchange = context.calls[0];
  assert.equal(exchange.options.method, 'POST');
  assert.equal(exchange.options.redirect, 'manual');
  assert.equal(new URLSearchParams(exchange.options.body).get('client_secret'), context.env.META_APP_SECRET);
  assert.equal(new URLSearchParams(exchange.options.body).get('redirect_uri'), FACEBOOK_REDIRECT_URI);
  assert.equal(context.calls.filter(call => call.options.method === 'POST').length, 2);
  assert.equal(context.calls.some(call => new URL(call.url).pathname.endsWith('/' + context.env.META_PAGE_ID)), true);
});

test('an accounts-list Page is accepted only with ANALYZE and a matching derived Page identity', async () => {
  const context = fixture();
  context.provider.accounts.data = [{ ...context.provider.page, tasks: ['ANALYZE'] }];
  await (await context.begin()).callback();
  assert.equal(context.calls.some(call => new URL(call.url).pathname.endsWith('/' + context.env.META_PAGE_ID)), false);
  const denied = fixture();
  denied.provider.accounts.data = [{ ...denied.provider.page, tasks: ['CREATE_CONTENT'] }];
  await assert.rejects((await denied.begin()).callback(), errorCode('facebook_analytics_scope_required'));
  assert.equal(denied.row(), undefined);
});

test('wrong Facebook owner, Page, Page token identity, or missing mandatory grant never saves credentials', async () => {
  for (const scenario of ['profile', 'page', 'pageIdentity', 'scope']) {
    const context = fixture();
    if (scenario === 'profile') context.provider.profile.id = '333333333';
    if (scenario === 'page') context.provider.page.id = '333333333';
    if (scenario === 'pageIdentity') context.provider.pageIdentity.id = '333333333';
    if (scenario === 'scope') context.provider.permissions.data[1].status = 'declined';
    const code = scenario === 'profile' ? 'facebook_oauth_profile_mismatch' : scenario === 'scope' ? 'facebook_analytics_scope_required' : 'facebook_oauth_page_mismatch';
    await assert.rejects((await context.begin()).callback(), errorCode(code));
    assert.equal(context.row(), undefined);
  }
  const optional = fixture();
  optional.provider.permissions.data = baseScopes.map(permission => ({ permission, status: 'granted' }));
  await (await optional.begin()).callback();
  assert.equal((await optional.client.status(optional.env)).connected, true);
  assert.equal((await optional.client.status(optional.env)).videoInsights, false);
});

test('expiry, changed app/profile/Page/key, and damaged ciphertext fail closed instead of using a legacy token', async () => {
  for (const change of ['expiry', 'data_expiry', 'app', 'profile', 'page', 'key', 'ciphertext', 'configuration']) {
    const context = fixture();
    await (await context.begin()).callback();
    if (change === 'expiry') context.clock.value += 60 * 86400000;
    if (change === 'data_expiry') context.sqlite.prepare('UPDATE cms_facebook_oauth_connections SET data_access_expires_at=?').run(context.clock.value);
    if (change === 'app') context.env.META_APP_ID = '333333333';
    if (change === 'profile') context.env.META_OWNER_USER_ID = '333333333';
    if (change === 'page') context.env.META_PAGE_ID = '333333333';
    if (change === 'key') context.env.CMS_OAUTH_ENCRYPTION_KEY = 'B'.repeat(43);
    if (change === 'ciphertext') context.sqlite.prepare("UPDATE cms_facebook_oauth_connections SET page_token_encrypted='v1.invalid.ciphertext'").run();
    if (change === 'configuration') delete context.env.META_APP_SECRET;
    assert.equal((await context.client.status(context.env)).connected, false);
    await assert.rejects(context.client.environment(context.env), errorCode('facebook_analytics_reconnect_required'));
  }
});

test('disconnect removes credentials, cancels pending state, and prevents all legacy fallback', async () => {
  const context = fixture();
  await (await context.begin()).callback();
  const pending = await context.begin();
  assert.deepEqual(await context.client.disconnect(context.env, manager), { connected: false });
  assert.equal(context.row().disabled, 1);
  assert.equal(context.row().page_token_encrypted, null);
  assert.equal((await context.client.status(context.env)).source, 'none');
  await assert.rejects(pending.callback(), errorCode('facebook_oauth_state_invalid'));
  await assert.rejects(context.client.environment(context.env), errorCode('facebook_analytics_reconnect_required'));
  delete context.env.META_APP_ID;
  await assert.rejects(context.client.environment(context.env), errorCode('facebook_analytics_reconnect_required'));
});

test('an explicit new owner authorization can reconnect after a disabled tombstone', async () => {
  const context = fixture();
  await context.client.disconnect(context.env, manager);
  await (await context.begin()).callback();
  assert.equal(context.row().disabled, 0);
  assert.equal(context.row().revision, 2);
  assert.equal((await context.client.status(context.env)).connected, true);
  assert.equal((await context.client.environment(context.env)).META_PAGE_ACCESS_TOKEN, context.provider.page.access_token);
});

test('disconnect wins over an authorization callback already exchanging credentials', async () => {
  let disconnected = false;
  const context = fixture({ fetchImpl: async url => {
    if (new URL(url).pathname.endsWith('/me/permissions') && !disconnected) {
      disconnected = true;
      await context.client.disconnect(context.env, manager);
    }
  } });
  await assert.rejects((await context.begin()).callback(), errorCode('facebook_analytics_reconnect_required'));
  assert.equal(context.row().disabled, 1);
  assert.equal(context.row().page_token_encrypted, null);
});

test('provider redirects, invalid payloads, and credential errors remain bounded and sanitized', async () => {
  for (const reply of [
    () => new Response('', { status: 302, headers: { Location: 'https://attacker.test/private-provider-diagnostic' } }),
    () => response({ error: { code: 190, message: 'private-provider-diagnostic' } }),
    () => new Response('x'.repeat(65537), { headers: { 'Content-Type': 'application/json' } }),
    () => new Response('<html>private-provider-diagnostic</html>', { headers: { 'Content-Type': 'text/html' } }),
  ]) {
    const context = fixture({ fetchImpl: async () => reply() });
    await assert.rejects((await context.begin()).callback(), error => error instanceof Error && typeof error.code === 'string' && !String(error).includes('private-provider-diagnostic'));
    assert.equal(context.row(), undefined);
    assert.equal(context.logs.join('').includes('private-provider-diagnostic'), false);
    assert.equal(context.calls.length, 1);
  }
});

test('a provider that does not settle is stopped by the request deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  const context = fixture({ fetchImpl: () => { started(); return new Promise(() => {}); } });
  const flow = await context.begin();
  const pending = flow.callback();
  const rejected = assert.rejects(pending, error => error.code === 'facebook_oauth_timeout' && error.status === 504);
  await ready;
  t.mock.timers.tick(8000);
  await rejected;
  assert.equal(context.row(), undefined);
  assert.equal(context.calls.length, 1);
});

test('storage errors never fall back to a legacy credential or expose database details', async () => {
  const context = fixture();
  context.env.CMS_DB = { prepare() { throw new Error('private-database-detail'); } };
  await assert.rejects(context.client.environment(context.env), errorCode('cms_storage_unavailable'));
  await assert.rejects(context.client.status(context.env), error => error.code === 'cms_storage_unavailable' && !String(error).includes('private-database-detail'));
});
