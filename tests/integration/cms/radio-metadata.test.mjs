import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRadioStatus } from '../../../server/cms/radio.mjs';
import { createRadioMetadata } from '../../../server/cms/radio-metadata.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const statsUrl = 'https://broadcast.shoutstream.co.uk:8078/stats?sid=1&json=1';
const historyUrl = 'https://broadcast.shoutstream.co.uk/json/stream/8078';
const startTime = Date.parse('2026-12-19T08:00:00Z');
const provider = {
  streamstatus: 1, currentlisteners: 87, songtitle: 'فيروز - أسامينا', servertitle: 'Rayan FM',
  bitrate: '128', samplerate: '44100', content: 'audio/aacp',
  adminpassword: 'private-value', listenerips: ['private-ip'],
};
const historyProvider = {
  status: true, nowplaying: provider.songtitle, coverart: 'https://broadcast.shoutstream.co.uk:2020/covers/test.png',
  trackhistory: ['عنوان الأغنية السابقة', 'Previous song'], connections: 999,
  private: 'private-value', covers: ['https://untrusted.example/private.png'],
};
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json;charset=utf-8', ...headers },
});
function memoryCache() {
  const entries = new Map();
  return {
    entries,
    async match(request) { return entries.get(request.url)?.clone(); },
    async put(request, response) { entries.set(request.url, response.clone()); },
  };
}
function fixture({ cache = null, fetchImpl } = {}) {
  const clock = { value: startTime };
  const calls = [];
  const logs = [];
  const options = {
    cache, now: () => clock.value, logger: { error: value => logs.push(value) },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return fetchImpl ? fetchImpl(url, options, calls) : json(url === statsUrl ? provider : historyProvider);
    },
  };
  const status = createRadioStatus(options);
  const metadata = createRadioMetadata({ ...options, radioStatus: status });
  return { status, metadata, clock, calls, logs };
}

test('metadata normalizes official stats and verified public history without provider private fields or cookies', async () => {
  const f = fixture();
  const data = await f.metadata({ upstream: 'https://untrusted.example' });
  assert.deepEqual(data, {
    station: 'Rayan FM', online: true, currentSong: provider.songtitle, currentListeners: 87,
    bitrateKbps: 128, sampleRateHz: 44100, format: 'audio/aacp',
    coverArt: historyProvider.coverart, trackHistory: historyProvider.trackhistory,
    updatedAt: new Date(startTime).toISOString(), stale: false,
    historyUpdatedAt: new Date(startTime).toISOString(), historyStale: false,
  });
  assert.equal(JSON.stringify(data).includes('private'), false);
  assert.deepEqual(new Set(f.calls.map(call => call.url)), new Set([statsUrl, historyUrl]));
  for (const { options } of f.calls) {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.Cookie, undefined);
    assert.equal(options.headers.Authorization, undefined);
  }
  assert.equal(data.currentListeners, 87, 'statistics count wins over the supplemental feed');
});

test('metadata polls shared statistics every fifteen seconds and history every sixty seconds without mutating callers', async () => {
  const f = fixture();
  const first = await f.metadata();
  first.trackHistory.push('mutated');
  await f.status();
  f.clock.value += 14999;
  assert.deepEqual((await f.metadata()).trackHistory, historyProvider.trackhistory);
  assert.equal(f.calls.length, 2);
  f.clock.value += 1;
  await Promise.all([f.metadata(), f.metadata()]);
  assert.equal(f.calls.filter(call => call.url === statsUrl).length, 2);
  assert.equal(f.calls.filter(call => call.url === historyUrl).length, 1);
  f.clock.value = startTime + 59999;
  await f.metadata();
  f.clock.value += 1;
  await f.metadata();
  assert.equal(f.calls.filter(call => call.url === historyUrl).length, 2);
  assert.equal(f.calls.filter(call => call.url === statsUrl).length, 3);
  const legacy = await f.status();
  assert.equal(Object.hasOwn(legacy, 'format'), false);
  assert.equal(Object.hasOwn(legacy, 'sampleRateHz'), false);
});

test('public history and technical statistics survive a new factory via bounded sanitized Cache API snapshots', async () => {
  const cache = memoryCache();
  const original = await fixture({ cache }).metadata();
  assert.equal(cache.entries.size, 2);
  for (const response of cache.entries.values()) {
    assert.equal(response.headers.get('Cache-Control'), 'public, max-age=120');
    assert.equal((await response.clone().text()).includes('private'), false);
  }
  const second = fixture({ cache, fetchImpl() { throw new Error('must-use-cache'); } });
  assert.deepEqual(await second.metadata(), original);
  assert.equal(second.calls.length, 0);
});

test('metadata never invents technical values when the provider omits them', async () => {
  const f = fixture({ fetchImpl: url => json(url === statsUrl
    ? { streamstatus: '0', currentlisteners: '0' }
    : { status: true, trackhistory: [] }) });
  const data = await f.metadata();
  assert.equal(data.online, false);
  assert.equal(data.currentListeners, 0);
  for (const field of ['currentSong', 'bitrateKbps', 'sampleRateHz', 'format', 'coverArt']) assert.equal(data[field], null, field);
  assert.deepEqual(data.trackHistory, []);
});

test('history failure does not hide healthy current metadata or retry the failed feed on every visitor request', async () => {
  const f = fixture({ fetchImpl(url) {
    if (url === historyUrl) throw new Error('private-provider-failure');
    return json(provider);
  } });
  const data = await f.metadata();
  assert.equal(data.currentSong, provider.songtitle);
  assert.equal(data.stale, false);
  assert.equal(data.historyStale, true);
  assert.equal(data.historyUpdatedAt, null);
  assert.deepEqual(data.trackHistory, []);
  f.clock.value += 15000;
  await f.metadata();
  assert.equal(f.calls.filter(call => call.url === historyUrl).length, 1);
  f.clock.value = startTime + 60000;
  await f.metadata();
  assert.equal(f.calls.filter(call => call.url === historyUrl).length, 2);
  assert.equal(f.logs.join('').includes('private-provider-failure'), false);
});

test('history fallback has its own stale timestamp and expires without affecting fresh statistics', async () => {
  let fail = false;
  const f = fixture({ fetchImpl: url => url === historyUrl && fail ? json({}, 503) : json(url === statsUrl ? provider : historyProvider) });
  const original = await f.metadata();
  fail = true;
  f.clock.value += 60000;
  const stale = await f.metadata();
  assert.equal(stale.stale, false);
  assert.equal(stale.historyStale, true);
  assert.equal(stale.historyUpdatedAt, original.historyUpdatedAt);
  assert.deepEqual(stale.trackHistory, original.trackHistory);
  f.clock.value = startTime + 120000;
  const expired = await f.metadata();
  assert.equal(expired.historyUpdatedAt, null);
  assert.deepEqual(expired.trackHistory, []);
});

test('provider outages mark statistics stale and never turn missing observations into offline or zero listeners', async () => {
  let fail = false;
  const f = fixture({ fetchImpl(url) {
    if (url === statsUrl && fail) throw new Error('provider-failure');
    return json(url === statsUrl ? provider : historyProvider);
  } });
  const initial = await f.metadata();
  fail = true;
  f.clock.value += 15000;
  const stale = await f.metadata();
  assert.equal(stale.stale, true);
  assert.equal(stale.online, true);
  assert.equal(stale.currentListeners, initial.currentListeners);
  assert.equal(stale.updatedAt, initial.updatedAt);
  f.clock.value = startTime + 120000;
  await assert.rejects(f.metadata(), error => error.code === 'radio_unavailable');
});

test('failed statistics refreshes wait fifteen seconds before retrying with either a stale or empty cache', async () => {
  for (const warm of [false, true]) {
    let fail = !warm;
    const f = fixture({ fetchImpl(url) {
      if (url === statsUrl && fail) throw new Error('provider-failure');
      return json(url === statsUrl ? provider : historyProvider);
    } });
    if (warm) {
      await f.metadata();
      f.clock.value += 15000;
      fail = true;
    }
    const attempt = async () => warm ? assert.equal((await f.metadata()).stale, true)
      : assert.rejects(f.metadata(), error => error.code === 'radio_unavailable');
    await attempt();
    const requests = f.calls.filter(call => call.url === statsUrl).length;
    fail = false;
    await attempt();
    f.clock.value += 14999;
    await attempt();
    assert.equal(f.calls.filter(call => call.url === statsUrl).length, requests);
    f.clock.value += 1;
    assert.equal((await f.metadata()).stale, false);
    assert.equal(f.calls.filter(call => call.url === statsUrl).length, requests + 1);
  }
});

test('mismatched titles and unapproved artwork cannot associate an older or external cover with the current song', async () => {
  for (const change of [
    { nowplaying: 'Older song' },
    { coverart: 'https://untrusted.example/cover.png' },
    { coverart: 'http://broadcast.shoutstream.co.uk/cover.png' },
    { coverart: 'https://private@broadcast.shoutstream.co.uk/cover.png' },
  ]) {
    const f = fixture({ fetchImpl: url => json(url === statsUrl ? provider : { ...historyProvider, ...change }) });
    assert.equal((await f.metadata()).coverArt, null);
  }
});

test('non-JSON, redirects, oversized and malformed history stay optional and never enter the cache', async () => {
  const bad = [
    () => json({ ...historyProvider, status: false }),
    () => json({ ...historyProvider, trackhistory: ['bad\u0000title'] }),
    () => json({ ...historyProvider, trackhistory: [12] }),
    () => json({ ...historyProvider, trackhistory: new Array(101).fill('track') }),
    () => new Response('private', { status: 302, headers: { Location: 'https://untrusted.example' } }),
    () => new Response('{}', { headers: { 'Content-Type': 'text/html' } }),
    () => new Response('{malformed', { headers: { 'Content-Type': 'application/json' } }),
    () => json({ ...historyProvider, ignored: 'x'.repeat(33000) }),
    () => json(historyProvider, 200, { 'Content-Length': '33000' }),
  ];
  for (const response of bad) {
    const cache = memoryCache();
    const f = fixture({ cache, fetchImpl: url => url === statsUrl ? json(provider) : response() });
    const data = await f.metadata();
    assert.equal(data.historyStale, true);
    assert.deepEqual(data.trackHistory, []);
    assert.equal(cache.entries.size, 1, 'only the valid statistics are cached');
  }
});

test('shared supplemental refreshes retain the native request context and enforce a four-second body deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  let signal;
  const f = fixture({ fetchImpl(url, options) {
    if (url === statsUrl) return json(provider);
    signal = options.signal;
    return new Response(new ReadableStream({ pull() { started(); return new Promise(() => {}); } }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } });
  const retained = [];
  const context = { waitUntil(value) { assert.equal(this, context); retained.push(value); } };
  await f.status();
  const pending = f.metadata(context);
  const second = f.metadata(context);
  await ready;
  t.mock.timers.tick(4000);
  const [one, two] = await Promise.all([pending, second]);
  assert.deepEqual(one, two);
  assert.equal(one.historyStale, true);
  assert.equal(signal.aborted, true);
  assert.equal(f.calls.filter(call => call.url === historyUrl).length, 1);
  await Promise.all(retained);
});

const metadataPath = 'https://admin.rayanfm.net/api/radio/metadata';
const metadataSnapshot = {
  station: 'Rayan FM', online: true, currentSong: provider.songtitle, currentListeners: 0,
  bitrateKbps: 128, sampleRateHz: 44100, format: 'audio/aacp', coverArt: historyProvider.coverart,
  trackHistory: historyProvider.trackhistory, updatedAt: new Date(startTime).toISOString(), stale: false,
  historyUpdatedAt: new Date(startTime).toISOString(), historyStale: false,
};

test('public metadata has explicit CORS and preserves saved listener visibility, including a genuine zero', async () => {
  for (const visible of [false, true]) {
    const contexts = [];
    const worker = createCmsWorker({
      authenticate() { throw new Error('public metadata must not authenticate'); },
      radioVisibility: { visible: async () => visible },
      radioAudience: { read: async () => ({ totalListeners: 0, stale: false }) },
      radioMetadata: async context => { contexts.push(context); return { ...metadataSnapshot, private: 'private-value' }; },
    });
    const context = { waitUntil() {} };
    const response = await worker.fetch(new Request(metadataPath, { headers: { Origin: 'https://rayanfm.net' } }), {}, context);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://rayanfm.net');
    assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await response.json(), { ...metadataSnapshot, currentListeners: visible ? 0 : null });
    assert.equal(contexts[0], context);
  }
});

test('metadata rejects arbitrary origins, methods and queries before performing any upstream work', async () => {
  let calls = 0;
  const worker = createCmsWorker({ radioMetadata() { calls++; throw new Error('must-not-read'); } });
  const request = (url = metadataPath, options = {}) => worker.fetch(new Request(url, options), {});
  assert.equal((await request(metadataPath, { headers: { Origin: 'https://untrusted.example' } })).status, 403);
  assert.equal((await request(metadataPath + '?url=https://untrusted.example')).status, 400);
  assert.equal((await request(metadataPath, { method: 'POST' })).status, 405);
  assert.equal((await request(metadataPath, { method: 'OPTIONS', headers: {
    Origin: 'https://www.rayanfm.net', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Accept',
  } })).status, 204);
  assert.equal((await request(metadataPath, { method: 'OPTIONS', headers: {
    Origin: 'https://rayanfm.net', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization',
  } })).status, 403);
  assert.equal(calls, 0);
  const unavailable = createCmsWorker({
    radioMetadata: async () => { throw new CmsError('radio_unavailable', 502); },
    radioVisibility: { visible: async () => false },
  });
  const failed = await unavailable.fetch(new Request(metadataPath), {});
  assert.equal(failed.status, 502);
  assert.deepEqual(await failed.json(), { error: 'radio_unavailable' });
});
