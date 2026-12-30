import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createYouTubeOAuth, YOUTUBE_CHANNEL_ID, YOUTUBE_REDIRECT_URI, YOUTUBE_SCOPES } from '../../../server/cms/youtube-oauth.mjs';

const manager = { sub: 'verified-manager', email: 'rayanfm90.2@gmail.com' };
const baseScopes = [YOUTUBE_SCOPES.channel, YOUTUBE_SCOPES.analytics];
const allScopes = [...baseScopes, YOUTUBE_SCOPES.monetary];
const response = body => Response.json(body);
const errorCode = code => error => error.code === code;

function fixture(overrides = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0003_youtube_oauth.sql', import.meta.url), 'utf8'));
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    async first() { return sqlite.prepare(sql).get(...args) || null; },
    async run() { return { meta: { changes: sqlite.prepare(sql).run(...args).changes } }; },
  });
  const db = { prepare: sql => statement(sql), async batch(items) {
    sqlite.exec('BEGIN');
    try { const values = []; for (const item of items) values.push(await item.run()); sqlite.exec('COMMIT'); return values; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  } };
  const env = { CMS_DB: db, CMS_YOUTUBE_CHANNEL_ID: YOUTUBE_CHANNEL_ID,
    CMS_YOUTUBE_CLIENT_ID: '123456789-test-reader.apps.googleusercontent.com', CMS_YOUTUBE_CLIENT_SECRET: 'client-secret-test-only', CMS_OAUTH_ENCRYPTION_KEY: 'A'.repeat(43) };
  const clock = { value: Date.parse('2026-11-22T08:00:00Z') };
  const calls = [];
  const logs = [];
  const codeTokens = { access_token: 'first-access-token-test-only', refresh_token: 'refresh-token-test-only', token_type: 'Bearer', expires_in: 3600, scope: allScopes.join(' ') };
  const refreshTokens = { access_token: 'refreshed-access-token-test-only', token_type: 'Bearer', expires_in: 3600 };
  const client = createYouTubeOAuth({ now: () => clock.value, logger: { error(value) { logs.push(value); } }, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (overrides.fetchImpl) return overrides.fetchImpl(url, options);
    if (url === 'https://oauth2.googleapis.com/revoke') return new Response(null, { status: 200 });
    if (url === 'https://oauth2.googleapis.com/token') return response(new URLSearchParams(options.body).get('grant_type') === 'authorization_code' ? codeTokens : refreshTokens);
    if (url === 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&maxResults=50') return response({ items: [{ id: YOUTUBE_CHANNEL_ID, snippet: { title: 'Rayan FM 90.2', thumbnails: { default: { url: 'https://yt3.googleusercontent.com/channel-picture' } } } }] });
    throw new Error('Unexpected network target');
  } });
  const begin = async monetary => {
    const flow = await client.start(env, manager, { monetary: monetary ?? true });
    const authorization = new URL(flow.authorizationUrl);
    const callback = (changes = {}, identity = manager, cookie = flow.cookie.split(';')[0]) => {
      const url = new URL(YOUTUBE_REDIRECT_URI);
      for (const [key, value] of Object.entries({ state: authorization.searchParams.get('state'), code: 'authorization-code-test-only', ...changes })) {
        if (value !== null) url.searchParams.set(key, value);
      }
      return client.callback(env, identity, new Request(url, { headers: { Cookie: cookie } }));
    };
    return { ...flow, authorization, callback };
  };
  return { sqlite, env, clock, calls, logs, client, begin, codeTokens, refreshTokens,
    row: () => sqlite.prepare("SELECT * FROM cms_oauth_connections WHERE provider='youtube'").get() };
}

test('unconfigured YouTube status is actionable without reading D1 or exposing settings', async () => {
  const client = createYouTubeOAuth();
  const result = await client.status({ CMS_YOUTUBE_CLIENT_SECRET: 'private-not-for-browser' });
  assert.deepEqual(result, { configured: false, connected: false, channel: null, scopes: [], monetary: false, connectedAt: null });
});

test('channel authorization requests only read scopes, PKCE, offline access and the fixed protected callback', async () => {
  const context = fixture();
  const flow = await context.begin();
  const url = flow.authorization;
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('redirect_uri'), YOUTUBE_REDIRECT_URI);
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.deepEqual(url.searchParams.get('scope').split(' '), allScopes);
  assert.match(url.searchParams.get('state'), /^[A-Za-z0-9_-]{43}$/);
  assert.match(flow.cookie, /Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600/);
  const saved = context.sqlite.prepare('SELECT * FROM cms_oauth_states').get();
  assert.notEqual(saved.state_hash, url.searchParams.get('state'));
  assert.equal(saved.owner_sub, manager.sub);
  assert.match(saved.verifier_encrypted, /^v1\./);
  const noRevenue = await context.begin(false);
  assert.deepEqual(noRevenue.authorization.searchParams.get('scope').split(' '), baseScopes);
  assert.equal(context.sqlite.prepare('SELECT COUNT(*) AS count FROM cms_oauth_states').get().count, 1);
});

test('state is bound to manager and browser, expires, and is consumed once before token exchange', async () => {
  const context = fixture();
  const flow = await context.begin();
  await assert.rejects(flow.callback({}, { ...manager, sub: 'another-device-manager' }), errorCode('youtube_oauth_state_invalid'));
  await assert.rejects(flow.callback({}, manager, '__Host-rayan-youtube-oauth=' + 'B'.repeat(43)), errorCode('youtube_oauth_state_invalid'));
  assert.equal(context.calls.length, 0);
  await flow.callback();
  assert.equal(context.calls.length, 2);
  await assert.rejects(flow.callback(), errorCode('youtube_oauth_state_invalid'));
  assert.equal(context.calls.length, 2);
  const expired = await context.begin();
  context.clock.value += 600000;
  await assert.rejects(expired.callback(), errorCode('youtube_oauth_state_invalid'));
});

test('verified channel refresh credentials are encrypted and never enter status or returned connection metadata', async () => {
  const context = fixture();
  const flow = await context.begin();
  await flow.callback();
  const row = context.row();
  assert.match(row.refresh_token_encrypted, /^v1\./);
  assert.equal(JSON.stringify(row).includes(context.codeTokens.refresh_token), false);
  const tokenCall = context.calls[0];
  assert.equal(tokenCall.options.redirect, 'manual');
  const verifier = new URLSearchParams(tokenCall.options.body).get('code_verifier');
  const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString('base64url');
  assert.equal(challenge, flow.authorization.searchParams.get('code_challenge'));
  assert.equal(JSON.stringify(context.sqlite.prepare('SELECT * FROM cms_oauth_states').all()).includes(verifier), false);
  assert.match(context.calls[1].url, /mine=true/);
  const status = await context.client.status(context.env);
  assert.equal(status.connected, true);
  assert.equal(status.channel.id, YOUTUBE_CHANNEL_ID);
  assert.equal(status.monetary, true);
  assert.equal(JSON.stringify(status).includes('token-test-only'), false);
  const [first, second] = await Promise.all([context.client.connection(context.env), context.client.connection(context.env)]);
  assert.equal(first.accessToken, context.refreshTokens.access_token);
  assert.equal(second.accessToken, first.accessToken);
  assert.equal(context.calls.length, 3);
  await context.client.connection(context.env);
  assert.equal(context.calls.length, 3);
  context.clock.value += 3600000;
  await context.client.connection(context.env);
  assert.equal(context.calls.length, 4);
});

test('wrong channel, missing read scopes, denied consent and absent offline tokens never create a connection', async () => {
  for (const scenario of ['wrong_channel', 'missing_scope', 'missing_refresh', 'denied']) {
    const context = fixture();
    const flow = await context.begin();
    if (scenario === 'missing_scope') context.codeTokens.scope = YOUTUBE_SCOPES.channel;
    if (scenario === 'missing_refresh') delete context.codeTokens.refresh_token;
    if (scenario === 'wrong_channel') {
      // Even a valid public channel ID is not accepted without the exact owned-channel match.
      context.codeTokens.scope = allScopes.join(' ');
      const wrong = fixture({ fetchImpl: async url => url.includes('oauth2.googleapis.com') ? response(context.codeTokens) : response({ items: [{ id: 'UCaaaaaaaaaaaaaaaaaaaaaa', snippet: { title: 'Different channel' } }] }) });
      const otherFlow = await wrong.begin();
      await assert.rejects(otherFlow.callback(), errorCode('youtube_analytics_channel_mismatch'));
      assert.equal(wrong.row(), undefined);
      continue;
    }
    const expected = scenario === 'missing_scope' ? 'youtube_analytics_scope_required' : scenario === 'missing_refresh' ? 'youtube_oauth_offline_access_required' : 'youtube_oauth_denied';
    await assert.rejects(flow.callback(scenario === 'denied' ? { error: 'access_denied', code: null } : {}), errorCode(expected));
    assert.equal(context.row(), undefined);
  }
});

test('narrowed grants and rotated refresh tokens become authoritative without a duplicate refresh', async () => {
  const context = fixture();
  await (await context.begin()).callback();
  context.refreshTokens.scope = baseScopes.join(' ');
  context.refreshTokens.refresh_token = 'rotated-refresh-token-test-only';
  const connected = await context.client.connection(context.env);
  assert.deepEqual(connected.scopes, baseScopes);
  assert.equal((await context.client.status(context.env)).monetary, false);
  await context.client.connection(context.env);
  assert.equal(context.calls.length, 3);
  assert.equal(JSON.stringify(context.row()).includes('rotated-refresh-token-test-only'), false);
});

test('an insufficient refreshed grant is persisted and cannot continue using the earlier permissions', async () => {
  const context = fixture();
  await (await context.begin()).callback();
  context.refreshTokens.scope = YOUTUBE_SCOPES.channel;
  await assert.rejects(context.client.connection(context.env), errorCode('youtube_analytics_scope_required'));
  assert.equal((await context.client.status(context.env)).connected, false);
  assert.deepEqual(JSON.parse(context.row().scopes_json), [YOUTUBE_SCOPES.channel]);
  await assert.rejects(context.client.connection(context.env), errorCode('youtube_analytics_scope_required'));
  assert.equal(context.calls.length, 3);
});

test('a concurrent reconnect discards the stale refresh result and retries the current connection once', async () => {
  for (const conflictEveryTime of [false, true]) {
    let context;
    let refreshes = 0;
    context = fixture({ fetchImpl: async (url, options) => {
      if (url.includes('/channels?')) return response({ items: [{ id: YOUTUBE_CHANNEL_ID, snippet: { title: 'Rayan FM' } }] });
      if (new URLSearchParams(options.body).get('grant_type') === 'authorization_code') return response(context.codeTokens);
      refreshes++;
      if (refreshes === 1 || conflictEveryTime) context.sqlite.prepare("UPDATE cms_oauth_connections SET revision=revision+1,channel_title='Current Rayan FM connection'").run();
      return response({ ...context.refreshTokens, access_token: `access-token-refresh-${refreshes}` });
    } });
    await (await context.begin()).callback();
    if (conflictEveryTime) await assert.rejects(context.client.connection(context.env), errorCode('youtube_analytics_reconnect_required'));
    else {
      const connected = await context.client.connection(context.env);
      assert.equal(connected.accessToken, 'access-token-refresh-2');
      assert.equal(connected.channel.title, 'Current Rayan FM connection');
      await context.client.connection(context.env);
    }
    assert.equal(refreshes, 2);
  }
});

test('changing the encryption key never reuses a previously cached access token', async () => {
  const context = fixture();
  await (await context.begin()).callback();
  await context.client.connection(context.env);
  context.env.CMS_OAUTH_ENCRYPTION_KEY = 'B'.repeat(43);
  await assert.rejects(context.client.connection(context.env), errorCode('youtube_analytics_reconnect_required'));
  assert.equal(context.calls.length, 3);
});

test('tampered ciphertext and changed client identity fail closed instead of releasing token material', async () => {
  const context = fixture();
  await (await context.begin()).callback();
  context.env.CMS_YOUTUBE_CLIENT_ID = '123456789-another-client.apps.googleusercontent.com';
  assert.equal((await context.client.status(context.env)).connected, false);
  await assert.rejects(context.client.connection(context.env), errorCode('youtube_analytics_reconnect_required'));
  context.env.CMS_YOUTUBE_CLIENT_ID = context.row().client_id;
  context.sqlite.prepare("UPDATE cms_oauth_connections SET refresh_token_encrypted='v1.invalid.ciphertext'").run();
  await assert.rejects(context.client.connection(context.env), errorCode('youtube_analytics_reconnect_required'));
  assert.equal(context.calls.length, 2);
});

test('provider credential errors stay sanitized and do not publish Google response bodies', async () => {
  const context = fixture({ fetchImpl: async () => new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'private-provider-diagnostic' }), { status: 400, headers: { 'Content-Type': 'application/json' } }) });
  await assert.rejects((await context.begin()).callback(), error => error.code === 'youtube_analytics_reconnect_required' && !String(error).includes('private-provider-diagnostic'));
  assert.equal(context.row(), undefined);
  assert.equal(context.logs.join('').includes('private-provider-diagnostic'), false);
});

test('disconnect revokes with a POST body, deletes connection and pending states, and invalidates cached tokens', async () => {
  const f = fixture();
  await (await f.begin()).callback();
  await f.client.connection(f.env);
  await f.begin();
  const result = await f.client.disconnect(f.env);
  assert.deepEqual(result, { connected: false, removed: true, revoked: true });
  assert.equal(f.row(), undefined);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM cms_oauth_states').get().count, 0);
  const revoke = f.calls.at(-1);
  assert.equal(revoke.url, 'https://oauth2.googleapis.com/revoke');
  assert.equal(revoke.options.method, 'POST');
  assert.equal(new URLSearchParams(revoke.options.body).get('token'), f.codeTokens.refresh_token);
  await assert.rejects(f.client.connection(f.env), errorCode('youtube_analytics_not_connected'));
  assert.equal((await f.client.status(f.env)).connected, false);
});

test('reconciliation removes a confirmed revoked grant but preserves authorization after a transient provider failure', async () => {
  for (const revoked of [true, false]) {
    let f;
    f = fixture({ fetchImpl: async (url, options) => {
      if (url.includes('/channels?')) return response({ items: [{ id: YOUTUBE_CHANNEL_ID, snippet: { title: 'Rayan FM' } }] });
      if (new URLSearchParams(options.body).get('grant_type') === 'authorization_code') return response(f.codeTokens);
      return Response.json({ error: revoked ? 'invalid_grant' : 'temporarily_unavailable' }, { status: revoked ? 400 : 503 });
    } });
    await (await f.begin()).callback();
    if (revoked) { await f.client.reconcile(f.env); assert.equal(f.row(), undefined); }
    else { await assert.rejects(f.client.reconcile(f.env), errorCode('youtube_analytics_unavailable')); assert.ok(f.row()); }
  }
});

test('local disconnect still deletes an unreadable saved credential and reports unconfirmed revocation', async () => {
  const f = fixture();
  await (await f.begin()).callback();
  f.env.CMS_OAUTH_ENCRYPTION_KEY = 'B'.repeat(43);
  assert.deepEqual(await f.client.disconnect(f.env), { connected: false, removed: true, revoked: false });
  assert.equal(f.row(), undefined);
});
