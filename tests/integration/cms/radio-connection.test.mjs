import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createRadioConnection, readShoutcastConnections, SHOUTCAST_LISTENERS_URL, SHOUTCAST_SUMMARY_URL } from '../../../server/cms/radio-connection.mjs';

const { Response, TextEncoder, URL, atob, btoa, crypto, queueMicrotask } = globalThis;
const password = 'customer-entered password:private-test-only';
const geo = async () => ({ countryForAddress: () => null, databaseDate: '2026-12-01' });
const code = value => error => error.code === value;
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function fixture(options = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0009_radio_connection.sql', import.meta.url), 'utf8'));
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    async first() { return sqlite.prepare(sql).get(...args) || null; },
    async run() { return { meta: { changes: sqlite.prepare(sql).run(...args).changes } }; },
  });
  const env = { CMS_DB: { prepare: sql => statement(sql) }, CMS_OAUTH_ENCRYPTION_KEY: 'A'.repeat(43) };
  const requests = [];
  const logs = [];
  const client = createRadioConnection({ now: () => Date.parse('2026-12-02T10:00:00Z'), countryLookup: geo, logger: { error: value => logs.push(value) }, ...options,
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return options.fetchImpl ? options.fetchImpl(url, init) : json([{ hostname: '192.0.2.123', useragent: 'VLC/3.0', uid: 'private-listener-id', xff: 'private-forwarded-address' }]);
    },
  });
  return { env, client, requests, logs, sqlite, row: () => sqlite.prepare('SELECT * FROM cms_radio_connections').get() };
}

test('unconfigured and environment-managed connections expose state only without touching D1 or an upstream', async () => {
  const client = createRadioConnection({ fetchImpl: () => { throw new Error('unexpected upstream'); } });
  assert.deepEqual(await client.status({}), { canConnect: false, connected: false, source: null, connectedAt: null, managedBy: null });
  const env = { CMS_DB: { prepare() { throw new Error('unexpected storage'); } }, CMS_OAUTH_ENCRYPTION_KEY: 'A'.repeat(43),
    MEDIACP_API_KEY: 'mediacp-private', SHOUTCAST_SOURCE_PASSWORD: password };
  assert.deepEqual(await client.status(env), { canConnect: false, connected: true, source: 'mediacp', connectedAt: null, managedBy: 'environment' });
  delete env.MEDIACP_API_KEY;
  assert.deepEqual(await client.status(env), { canConnect: false, connected: true, source: 'shoutcast', connectedAt: null, managedBy: 'environment' });
  await assert.rejects(client.connect(env, { password }), code('radio_connection_managed_by_environment'));
});

test('an ordinary source password accepted by the fixed listener read and ready offline database precedes encrypted storage without a second request', async () => {
  const f = fixture();
  assert.deepEqual(await f.client.status(f.env), { canConnect: true, connected: false, source: null, connectedAt: null, managedBy: null });
  const status = await f.client.connect(f.env, { password });
  assert.deepEqual(status, { canConnect: true, connected: true, source: 'shoutcast', connectedAt: '2026-12-02T10:00:00.000Z', managedBy: 'cms' });
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].url, SHOUTCAST_LISTENERS_URL);
  assert.equal(new URL(f.requests[0].url).protocol, 'http:');
  assert.equal(new URL(f.requests[0].url).host, 'broadcast.shoutstream.co.uk:8078');
  assert.equal(new URL(f.requests[0].url).pathname, '/admin.cgi');
  assert.equal(new URL(f.requests[0].url).searchParams.get('sid'), '1');
  assert.equal(new URL(f.requests[0].url).username, '');
  assert.equal(new URL(f.requests[0].url).password, '');
  assert.equal(f.requests[0].url.includes(password), false);
  assert.equal(f.requests[0].init.method, 'GET');
  assert.equal(f.requests[0].init.headers.Authorization, 'Basic ' + btoa('admin:' + password));
  assert.equal(f.requests[0].init.credentials, 'omit');
  assert.equal(f.requests[0].init.redirect, 'manual');
  const saved = f.row();
  assert.match(saved.password_encrypted, /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/);
  assert.equal(JSON.stringify(saved).includes(password), false);
  assert.equal(JSON.stringify(saved).includes(btoa(password)), false);
  assert.equal(JSON.stringify(status).includes(password), false);
  assert.equal((await f.client.resolve(f.env)).credential, password);
  const original = saved.password_encrypted;
  await f.client.connect(f.env, { password });
  assert.notEqual(f.row().password_encrypted, original, 'each save uses a fresh nonce');
  for (const privateField of ['hostname', 'useragent', 'uid', 'xff', '192.0.2.123', 'private-listener-id']) {
    assert.equal(JSON.stringify(f.row()).includes(privateField), false);
    assert.equal(JSON.stringify(status).includes(privateField), false);
  }
});

test('source-password access falls back only from 401/403 to the fixed full-summary listeners array using the same credential', async () => {
  for (const firstStatus of [401, 403]) {
    const f = fixture({ fetchImpl: async url => url === SHOUTCAST_LISTENERS_URL
      ? json({ detail: 'private rejected body' }, firstStatus)
      : json({ currentlisteners: 1, sourceip: 'private-source-address', songhistory: [{ title: 'private-title' }],
        listeners: [{ hostname: '192.0.2.123', useragent: 'VLC', uid: 'private-listener' }] }),
    });
    assert.equal((await f.client.connect(f.env, { password })).connected, true);
    assert.deepEqual(f.requests.map(request => request.url), [SHOUTCAST_LISTENERS_URL, SHOUTCAST_SUMMARY_URL]);
    for (const request of f.requests) {
      assert.equal(new URL(request.url).protocol, 'http:');
      assert.equal(new URL(request.url).host, 'broadcast.shoutstream.co.uk:8078');
      assert.equal(new URL(request.url).pathname, '/admin.cgi');
      assert.equal(new URL(request.url).searchParams.get('sid'), '1');
      assert.equal(request.init.headers.Authorization, 'Basic ' + btoa('admin:' + password));
      assert.equal(request.init.method, 'GET');
      assert.equal(request.init.redirect, 'manual');
      assert.equal(request.url.includes(password), false);
      assert.equal(new URL(request.url).searchParams.has('pass'), false);
    }
    const output = JSON.stringify({ row: f.row(), status: await f.client.status(f.env) });
    for (const value of [password, 'private-source-address', 'private-title', 'private-listener', '192.0.2.123']) assert.equal(output.includes(value), false);
  }
});

test('full-summary listeners must be an explicit array; absent, malformed, oversized or rejected responses never save', async () => {
  for (const body of [{ currentlisteners: 0 }, {}, { listeners: null }, { listeners: {} }, { listeners: '[]' }, [], { listeners: [null] },
    { listeners: Array.from({ length: 1001 }, () => ({ hostname: '192.0.2.1', useragent: '' })) }]) {
    const f = fixture({ fetchImpl: async url => url === SHOUTCAST_LISTENERS_URL ? json({}, 403) : json(body) });
    await assert.rejects(f.client.connect(f.env, { password }), error => ['radio_connection_invalid_response', 'radio_connection_capacity_exceeded'].includes(error.code));
    assert.equal(f.row(), undefined);
    assert.equal(f.requests.length, 2);
  }
  const empty = fixture({ fetchImpl: async url => url === SHOUTCAST_LISTENERS_URL ? json({}, 401) : json({ listeners: [] }) });
  assert.equal((await empty.client.connect(empty.env, { password })).connected, true, 'an explicit empty listener array is a genuine valid snapshot');
  const wrong = fixture({ fetchImpl: async () => json({ private: password }, 401) });
  await assert.rejects(wrong.client.connect(wrong.env, { password }), error => error.code === 'radio_credentials_rejected' && error.status === 422 && !error.message.includes(password));
  assert.equal(wrong.row(), undefined);
  assert.deepEqual(wrong.requests.map(request => request.url), [SHOUTCAST_LISTENERS_URL, SHOUTCAST_SUMMARY_URL]);
});

test('no fallback follows malformed successful reads or provider errors; one original deadline covers the second read', async () => {
  for (const response of [() => json({ listeners: [] }), () => json([], 502), () => new Response('private login', { headers: { 'Content-Type': 'text/html' } })]) {
    const f = fixture({ fetchImpl: response });
    await assert.rejects(f.client.connect(f.env, { password }));
    assert.equal(f.requests.length, 1);
  }
  let timeout;
  let timeoutCount = 0;
  let secondStarted;
  const started = new Promise(resolve => { secondStarted = resolve; });
  const f = fixture({
    setTimer(callback, duration) { timeoutCount++; assert.equal(duration, 8000); timeout = callback; return 1; }, clearTimer() {},
    fetchImpl: async url => {
      if (url === SHOUTCAST_LISTENERS_URL) return json({}, 401);
      secondStarted();
      return new Promise(() => {});
    },
  });
  const pending = f.client.connect(f.env, { password });
  await started;
  timeout();
  await assert.rejects(pending, code('radio_connection_timeout'));
  assert.equal(timeoutCount, 1);
  assert.equal(f.requests.length, 2);
  assert.equal(f.requests[1].init.signal.aborted, true);
  assert.equal(f.row(), undefined);
});

test('saved secrets are bound to the pinned connection AAD and encryption key, and tampering requires reconnecting', async () => {
  const f = fixture();
  await f.client.connect(f.env, { password });
  const [, nonce, cipher] = f.row().password_encrypted.split('.');
  const unb64 = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), character => character.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', unb64(f.env.CMS_OAUTH_ENCRYPTION_KEY), 'AES-GCM', false, ['decrypt']);
  await assert.rejects(crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(nonce), additionalData: new TextEncoder().encode('youtube:refresh-token') }, key, unb64(cipher)));
  assert.equal((await f.client.status({ ...f.env, CMS_OAUTH_ENCRYPTION_KEY: 'B'.repeat(43) })).connected, false);
  f.sqlite.prepare("UPDATE cms_radio_connections SET password_encrypted=?").run('v1.' + nonce + '.' + 'A'.repeat(cipher.length));
  assert.deepEqual(await f.client.status(f.env), { canConnect: true, connected: false, source: null, connectedAt: null, managedBy: null });
});

test('HTTP reporting retains the original v1 encryption context for previously saved credentials', async () => {
  const f = fixture();
  const key = await crypto.subtle.importKey('raw', new Uint8Array(32), 'AES-GCM', false, ['encrypt']);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const priorContext = 'rayan-cms:radio:shoutcast:admin-password:v1:https://broadcast.shoutstream.co.uk:8078/admin.cgi?sid=1&mode=viewjson&page=3';
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: new TextEncoder().encode(priorContext) }, key, new TextEncoder().encode(password));
  const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const savedAt = Date.parse('2026-12-02T09:00:00Z');
  f.sqlite.prepare("INSERT INTO cms_radio_connections(id,password_encrypted,connected_at,updated_at) VALUES('shoutcast',?,?,?)")
    .run(`v1.${encode(nonce)}.${encode(encrypted)}`, savedAt, savedAt);
  const resolved = await f.client.resolve(f.env);
  assert.equal(resolved.credential, password);
  assert.equal(resolved.managedBy, 'cms');
  assert.equal(resolved.connectedAt, '2026-12-02T09:00:00.000Z');
  assert.equal(f.requests.length, 0, 'reading stored metadata never contacts the HTTP endpoint');
});

test('invalid input, rejected credentials, malformed lists, and missing geography never save or replace a credential', async () => {
  for (const input of [{}, { password: '' }, { password: 123 }, { password: 'x\nsecret' }, { password: 'x'.repeat(1025) }, { password, url: 'https://evil.example' }]) {
    const f = fixture();
    await assert.rejects(f.client.connect(f.env, input), code('radio_password_invalid'));
    assert.equal(f.requests.length, 0);
    assert.equal(f.row(), undefined);
  }
  for (const [response, expected, status] of [
    [() => json({ private: password }, 401), 'radio_credentials_rejected', 422],
    [() => json({ private: password }, 403), 'radio_credentials_rejected', 422],
    [() => json({ listeners: [] }), 'radio_connection_invalid_response', 502],
    [() => json([null]), 'radio_connection_invalid_response', 502],
    [() => json([{ hostname: {}, useragent: 'VLC' }]), 'radio_connection_invalid_response', 502],
    [() => new Response('private login page', { headers: { 'Content-Type': 'text/html' } }), 'radio_connection_invalid_response', 502],
    [() => new Response(null, { status: 302, headers: { Location: 'https://evil.example/?secret=' + password } }), 'radio_connection_unavailable', 502],
  ]) {
    const f = fixture({ fetchImpl: response });
    await assert.rejects(f.client.connect(f.env, { password }), error => error.code === expected && error.status === status && !error.message.includes(password));
    assert.equal(f.row(), undefined);
  }
  const unavailable = new Error('private geo detail');
  unavailable.code = 'radio_country_database_unavailable';
  const noGeo = fixture({ countryLookup: async () => { throw unavailable; } });
  await assert.rejects(noGeo.client.connect(noGeo.env, { password }), code('radio_country_database_unavailable'));
  assert.equal(noGeo.row(), undefined);
  const existing = fixture();
  await existing.client.connect(existing.env, { password });
  const prior = existing.row().password_encrypted;
  const rejected = createRadioConnection({ countryLookup: geo, fetchImpl: async () => json({}, 401) });
  await assert.rejects(rejected.connect(existing.env, { password: 'wrong-private-password' }), code('radio_credentials_rejected'));
  assert.equal(existing.row().password_encrypted, prior);
});

test('disconnect removes only the saved credential and makes no provider mutation, including when an environment source takes precedence', async () => {
  const f = fixture();
  await f.client.connect(f.env, { password });
  const requests = f.requests.length;
  const result = await f.client.disconnect({ ...f.env, MEDIACP_API_KEY: 'environment-key' });
  assert.equal(result.source, 'mediacp');
  assert.equal(result.connected, true);
  assert.equal(result.managedBy, 'environment');
  assert.equal(f.row(), undefined);
  assert.equal(f.requests.length, requests);
  assert.equal((await f.client.disconnect(f.env)).connected, false);
});

test('SHOUTcast body/row boundaries are enforced before aggregation and extra private fields are discarded', async () => {
  const rows = Array.from({ length: 1000 }, () => ({ hostname: '192.0.2.1', useragent: 'VLC', xff: 'sensitive', referer: 'sensitive', uid: 'sensitive' }));
  const result = await readShoutcastConnections(password, { fetchImpl: async () => json(rows) });
  assert.equal(result.length, 1000);
  assert.deepEqual(Object.keys(result[0]), ['address', 'agent']);
  await assert.rejects(readShoutcastConnections(password, { fetchImpl: async () => json([...rows, rows[0]]) }), code('radio_connection_capacity_exceeded'));
  await assert.rejects(readShoutcastConnections(password, { fetchImpl: async () => json([], 200, { 'Content-Length': '2097153' }) }), code('radio_connection_invalid_response'));
  await assert.rejects(readShoutcastConnections(password, { fetchImpl: async () => new Response(' '.repeat(2097153), { headers: { 'Content-Type': 'application/json' } }) }), code('radio_connection_invalid_response'));
});

test('timeouts, storage failures and upstream exceptions return fixed errors without secrets or partial saves', async () => {
  const f = fixture({ fetchImpl: () => new Promise(() => {}), setTimer(callback) { queueMicrotask(callback); return 1; }, clearTimer() {} });
  await assert.rejects(f.client.connect(f.env, { password }), error => error.code === 'radio_connection_timeout' && error.status === 504);
  assert.equal(f.row(), undefined);
  const upstream = fixture({ fetchImpl: async () => { throw new Error(password); } });
  await assert.rejects(upstream.client.connect(upstream.env, { password }), error => error.code === 'radio_connection_unavailable' && !error.message.includes(password));
  const env = { CMS_DB: { prepare() { throw new Error(password); } }, CMS_OAUTH_ENCRYPTION_KEY: 'A'.repeat(43) };
  await assert.rejects(createRadioConnection().status(env), error => error.code === 'cms_storage_unavailable' && !error.message.includes(password));
});

test('connection diagnostics contain only fixed stages, HTTP statuses and whitelisted error types, never exception markers or provider data', async () => {
  const privateMarker = 'private-marker-password-ip-signature-body';
  const f = fixture({ fetchImpl: async url => {
    if (url === SHOUTCAST_LISTENERS_URL) return json({ privateMarker }, 403, { 'X-Private': privateMarker });
    const failure = new TypeError(privateMarker + ' ' + password + ' https://private.example/192.0.2.1');
    failure.body = privateMarker;
    failure.headers = { Authorization: privateMarker };
    throw failure;
  } });
  await assert.rejects(f.client.connect(f.env, { password }), code('radio_connection_unavailable'));
  assert.deepEqual(f.logs.map(value => JSON.parse(value)), [
    { event: 'cms_radio_connection_diagnostic', stage: 'listener_response', upstreamStatus: 403 },
    { event: 'cms_radio_connection_diagnostic', stage: 'summary_fetch_failed', errorName: 'TypeError', errorClass: 'runtime_error' },
    { event: 'cms_radio_connection_diagnostic', stage: 'check_failed', errorName: 'TypeError', errorClass: 'runtime_error' },
  ]);
  for (const value of [privateMarker, password, '192.0.2.1', 'private.example', 'Authorization', 'X-Private']) assert.equal(JSON.stringify(f.logs).includes(value), false);
  const customName = fixture({ fetchImpl: async () => { const failure = new Error(privateMarker); failure.name = privateMarker; throw failure; } });
  await assert.rejects(customName.client.connect(customName.env, { password }));
  assert.equal(JSON.stringify(customName.logs).includes(privateMarker), false);
  assert.equal(JSON.parse(customName.logs[0]).errorName, 'Unknown');
  const decode = fixture({ fetchImpl: async () => new Response(new Uint8Array([0xff]), { headers: { 'Content-Type': 'application/json' } }) });
  await assert.rejects(decode.client.connect(decode.env, { password }));
  assert.equal(decode.logs.some(value => JSON.parse(value).stage === 'body_decode_failed'), true);
  const noGeo = fixture({ countryLookup: async () => { const failure = new Error(privateMarker); failure.code = 'radio_country_database_unavailable'; throw failure; } });
  await assert.rejects(noGeo.client.connect(noGeo.env, { password }), code('radio_country_database_unavailable'));
  assert.equal(noGeo.logs.some(value => JSON.parse(value).stage === 'country_lookup_failed'), true);
  assert.equal(JSON.stringify(noGeo.logs).includes(privateMarker), false);
});
