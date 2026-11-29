import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRadioStatus } from '../../../server/cms/radio.mjs';

const upstream = 'https://broadcast.shoutstream.co.uk:8078/stats?sid=1&json=1';
const startTime = Date.parse('2026-11-22T08:00:00Z');
const provider = {
  streamstatus: 1, streamlisted: 0, currentlisteners: 34, uniquelisteners: 31,
  peaklisteners: 42, maxlisteners: 1000, songtitle: '',
  servertitle: 'Dynamic Resonance Radio - Classic Rock', bitrate: '128', streamuptime: 46319,
  adminpassword: 'must-not-be-exposed', listenerips: ['private-listener-record'], serverurl: 'http://www.shoutcast.com',
};
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json;charset=utf-8', ...headers },
});
const unavailable = error => error.code === 'radio_unavailable' && error.status === 502;

function fixture({ fetchImpl, cache = null } = {}) {
  const clock = { value: startTime };
  const calls = [];
  const logs = [];
  const read = createRadioStatus({
    now: () => clock.value, cache, logger: { error(value) { logs.push(value); } },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return fetchImpl ? fetchImpl(url, options, calls) : json(provider);
    },
  });
  return { read, clock, calls, logs };
}

function memoryCache() {
  const entries = new Map();
  return {
    entries,
    async match(request) { return entries.get(request.url)?.clone(); },
    async put(request, response) { entries.set(request.url, response.clone()); },
  };
}

test('radio fetches only the fixed HTTPS source and exposes the normalized field whitelist', async () => {
  const context = fixture();
  const data = await context.read({ upstream: 'https://untrusted.example', sid: 999 });
  assert.deepEqual(data, {
    station: 'Rayan FM', online: true, directoryListed: false,
    currentListeners: 34, uniqueListeners: 31, peakListeners: 42, maxListeners: 1000, uptimeSeconds: 46319,
    currentSong: null, reportedStation: 'Dynamic Resonance Radio - Classic Rock', bitrateKbps: 128,
    updatedAt: new Date(startTime).toISOString(), stale: false,
  });
  assert.equal(context.calls[0].url, upstream);
  assert.equal(context.calls[0].options.redirect, 'manual');
  assert.equal(context.calls[0].options.credentials, 'omit');
  assert.equal(context.calls[0].options.headers.Authorization, undefined);
  assert.equal(JSON.stringify(data).includes('must-not-be-exposed'), false);
  assert.equal(JSON.stringify(data).includes('private-listener-record'), false);
});

test('missing optional fields are null while actual offline and zero values remain distinct', async () => {
  const context = fixture({ fetchImpl: () => json({ streamstatus: '0', currentlisteners: '0', songtitle: '  ' }) });
  const data = await context.read();
  assert.equal(data.online, false);
  assert.equal(data.currentListeners, 0);
  for (const field of ['directoryListed', 'uniqueListeners', 'peakListeners', 'maxListeners', 'uptimeSeconds', 'currentSong', 'reportedStation', 'bitrateKbps']) {
    assert.equal(data[field], null, field);
  }
});

test('fresh snapshots are isolated copies cached for thirty seconds and concurrent refreshes coalesce', async () => {
  let release;
  let block = false;
  const gate = new Promise(resolve => { release = resolve; });
  const context = fixture({ async fetchImpl() { if (block) await gate; return json(provider); } });
  const first = await context.read();
  first.currentListeners = 999;
  context.clock.value += 29999;
  assert.equal((await context.read()).currentListeners, 34);
  assert.equal(context.calls.length, 1);
  block = true;
  context.clock.value += 1;
  const one = context.read();
  const two = context.read();
  release();
  assert.deepEqual(await one, await two);
  assert.equal(context.calls.length, 2);
  assert.equal((await context.read()).stale, false);
});

test('each shared refresh retains its owner with the native context receiver, while warm reads add no background work', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const context = fixture({ async fetchImpl() { await gate; return json(provider); } });
  const retained = [];
  const owner = { waitUntil(promise) { assert.equal(this, owner); retained.push(promise); } };
  const laterRetained = [];
  const follower = { waitUntil(promise) { assert.equal(this, follower); laterRetained.push(promise); } };

  const first = context.read(owner);
  const second = context.read(follower);
  assert.equal(retained.length, 1);
  assert.equal(laterRetained.length, 0);
  release();
  const [one, two] = await Promise.all([first, second]);
  assert.deepEqual(one, two);
  assert.deepEqual(await retained[0], one);
  assert.equal(context.calls.length, 1);

  await context.read(follower);
  assert.equal(laterRetained.length, 0);
  context.clock.value += 30000;
  await context.read(follower);
  assert.equal(laterRetained.length, 1);
  await laterRetained[0];
  assert.equal(context.calls.length, 2);
});

test('retained background failures settle safely while callers still receive the real provider error', async () => {
  let fail = true;
  const context = fixture({ fetchImpl() {
    if (fail) throw new Error('private-provider-detail');
    return json(provider);
  } });
  const retained = [];
  const owner = { waitUntil(promise) { assert.equal(this, owner); retained.push(promise); } };
  await assert.rejects(() => context.read(owner), unavailable);
  assert.equal(retained.length, 1);
  assert.equal(await retained[0], undefined);
  assert.equal(context.calls.length, 1);
  assert.equal(context.logs.join('').includes('private-provider-detail'), false);

  // A failed refresh clears the shared promise and remains usable without an HTTP context.
  fail = false;
  assert.equal((await context.read()).stale, false);
  assert.equal(retained.length, 1);
  assert.equal(context.calls.length, 2);
});

test('Cache API shares sanitized snapshots across factories under an internal key with a bounded lifetime', async () => {
  const cache = memoryCache();
  const first = fixture({ cache });
  const initial = await first.read();
  assert.equal(cache.entries.size, 1);
  const [key, response] = [...cache.entries][0];
  assert.equal(new URL(key).hostname.endsWith('.invalid'), true);
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=120');
  assert.equal((await response.clone().text()).includes('must-not-be-exposed'), false);
  const second = fixture({ cache, fetchImpl() { throw new Error('should-not-fetch'); } });
  assert.deepEqual(await second.read(), initial);
  assert.equal(second.calls.length, 0);
  second.clock.value += 31000;
  const stale = await second.read();
  assert.equal(stale.stale, true);
  assert.equal(stale.updatedAt, initial.updatedAt);
  second.clock.value = startTime + 120000;
  await assert.rejects(() => second.read(), unavailable);
});

test('upstream errors allow only explicitly stale snapshots younger than two minutes and never reset their timestamp', async () => {
  let fail = false;
  const context = fixture({ fetchImpl() { if (fail) throw new Error('secret-provider-error'); return json(provider); } });
  const original = await context.read();
  fail = true;
  context.clock.value += 30000;
  assert.deepEqual(await context.read(), { ...original, stale: true });
  context.clock.value = startTime + 119999;
  assert.equal((await context.read()).stale, true);
  context.clock.value = startTime + 120000;
  await assert.rejects(() => context.read(), unavailable);
  assert.ok(context.logs.length > 0);
  assert.ok(context.logs.every(line => line === '{"event":"cms_radio_status_failed","code":"radio_unavailable"}'));
  assert.equal(context.logs.join('').includes('secret-provider-error'), false);
});

test('provider recovery replaces stale data and optional cache failures cannot break a successful response', async () => {
  let fail = false;
  const context = fixture({
    cache: { match() { throw new Error('cache-error'); }, put() { throw new Error('cache-error'); } },
    fetchImpl() { return fail ? json({ private: 'upstream-body' }, 503) : json({ ...provider, currentlisteners: 0 }); },
  });
  const initial = await context.read();
  fail = true;
  context.clock.value += 31000;
  assert.equal((await context.read()).stale, true);
  fail = false;
  context.clock.value += 1000;
  const recovered = await context.read();
  assert.equal(recovered.stale, false);
  assert.equal(recovered.currentListeners, 0);
  assert.notEqual(recovered.updatedAt, initial.updatedAt);
});

test('invalid provider shapes, statuses, counters and text fail without invented zero values or provider details', async () => {
  const invalidBodies = [
    null, [], {}, { streamstatus: null }, { streamstatus: true }, { streamstatus: 2 }, { streamstatus: 'true' },
    { ...provider, currentlisteners: -1 }, { ...provider, uniquelisteners: 1.5 },
    { ...provider, maxlisteners: '1e3' }, { ...provider, peaklisteners: 'NaN' },
    { ...provider, currentlisteners: 2147483648 }, { ...provider, bitrate: '128.0' },
    { ...provider, bitrate: 100001 }, { ...provider, streamlisted: 3 },
    { ...provider, songtitle: ['bad-shape'] }, { ...provider, songtitle: 'x'.repeat(1001) },
    { ...provider, servertitle: 'bad\u0000title' },
  ];
  for (const body of invalidBodies) {
    const context = fixture({ fetchImpl: () => json(body) });
    await assert.rejects(() => context.read(), unavailable);
    assert.equal(context.calls.length, 1);
  }
});

test('non-JSON, redirect, HTTP failure, malformed and oversized responses cannot enter the cache', async () => {
  const cases = [
    () => new Response('private-body', { status: 302, headers: { Location: 'https://untrusted.example' } }),
    () => json({ private: 'raw-provider-body' }, 500),
    () => new Response('{}', { headers: { 'Content-Type': 'text/html' } }),
    () => new Response('{invalid', { headers: { 'Content-Type': 'application/json' } }),
    () => json({ ...provider, ignored: 'x'.repeat(17000) }),
    () => json(provider, 200, { 'Content-Length': '17000' }),
  ];
  for (const response of cases) {
    const cache = memoryCache();
    const context = fixture({ cache, fetchImpl: response });
    await assert.rejects(() => context.read(), unavailable);
    assert.equal(cache.entries.size, 0);
    assert.equal(context.calls.length, 1);
    assert.equal(context.logs.join('').includes('private-body'), false);
  }
});

test('corrupt, future or expired cache entries cannot override a valid provider response', async () => {
  const cache = memoryCache();
  await fixture({ cache }).read();
  const key = [...cache.entries.keys()][0];
  const valid = await cache.entries.get(key).clone().json();
  for (const change of [
    { online: 'true' }, { updatedAt: new Date(startTime + 1).toISOString() },
    { updatedAt: new Date(startTime - 120000).toISOString() },
    { currentListeners: -1 }, { station: 'Untrusted station' },
  ]) {
    cache.entries.set(key, json({ ...valid, ...change }));
    const context = fixture({ cache });
    assert.equal((await context.read()).currentListeners, 34);
    assert.equal(context.calls.length, 1);
  }
});

test('the four-second deadline aborts an unresponsive fetch without publishing fake offline data', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  let signal;
  const context = fixture({ fetchImpl(_url, options) {
    signal = options.signal;
    started();
    return new Promise(() => {});
  } });
  const pending = context.read();
  const rejected = assert.rejects(pending, unavailable);
  await ready;
  t.mock.timers.tick(4000);
  await rejected;
  assert.equal(signal.aborted, true);
});

test('the same deadline covers stalled response bodies', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  let signal;
  const context = fixture({ fetchImpl(_url, options) {
    signal = options.signal;
    return new Response(new ReadableStream({ pull() { started(); return new Promise(() => {}); } }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } });
  const pending = context.read();
  const rejected = assert.rejects(pending, unavailable);
  await ready;
  t.mock.timers.tick(4000);
  await rejected;
  assert.equal(signal.aborted, true);
});
