import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRadioListeners, classifyRadioListener } from '../../../server/cms/radio-listeners.mjs';
import { SHOUTCAST_LISTENERS_URL } from '../../../server/cms/radio-connection.mjs';

const { Response, ReadableStream, TextEncoder, URL } = globalThis;
const origin = 'https://broadcast.shoutstream.co.uk:2020/api/332/media-service/connections';
const key = 'private-mediacp-key-never-return';
const env = { MEDIACP_API_KEY: key };
const row = overrides => ({ country_code: 'SY', country_name: 'Syria', hostname: '192.0.2.123', agent: 'VLC/3.0.21 LibVLC/3.0.21', connecttime: '52 seconds ago', ...overrides });
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const page = (data, extra = {}) => ({ data, page: 1, pages: 1, total: data.length, ...extra });
const silent = { error() {} };
const unavailable = report => {
  assert.equal(report.availability, 'unavailable');
  assert.equal(report.totalListeners, null);
  assert.equal(report.unknownCountryListeners, null);
  assert.equal(report.unknownPlatformListeners, null);
  assert.equal(report.unknownDeviceListeners, null);
  assert.deepEqual(report.countries, []);
  assert.deepEqual(report.platforms, []);
  assert.deepEqual(report.devices, []);
};

test('MediaCP uses only pinned read-only service URLs and returns aggregates without IP, hostname, connection times or raw user-agents', async () => {
  const requests = [];
  const get = createRadioListeners({ logger: silent, fetchImpl: async (url, options) => {
    requests.push({ url, options });
    return json(page([
      row({ country_code: 'sy', country_name: 'private-provider-country-label', agent: 'TuneIn Radio/31.4 (Android 14)' }),
      row({ country_code: 'US', agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1' }),
      row({ country_code: 'none', agent: 'Mozilla/5.0' }),
      row({ country_code: 'SY', agent: 'VLC/3.0.21' }),
    ]));
  } });
  const report = await get(env);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, origin + '?page=1');
  assert.equal(requests[0].options.method, 'GET');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer ' + key);
  assert.equal(requests[0].options.redirect, 'manual');
  assert.equal(requests[0].options.credentials, 'omit');
  assert.equal(report.availability, 'available');
  assert.equal(report.totalListeners, 4);
  assert.deepEqual(report.countries, [{ code: 'SY', name: 'Syria', listeners: 2 }, { code: 'US', name: 'United States', listeners: 1 }]);
  assert.equal(report.unknownCountryListeners, 1);
  assert.equal(report.unknownPlatformListeners, 1);
  assert.equal(report.unknownDeviceListeners, 2);
  const serialized = JSON.stringify(report);
  for (const privateValue of [key, '192.0.2.123', 'hostname', 'agent', 'connecttime', '52 seconds ago', 'private-provider-country-label', 'Mozilla/', 'VLC/3.0.21']) assert.equal(serialized.includes(privateValue), false);
  assert.equal(report.platforms.find(item => item.key === 'web-browser').listeners, 1);
});

test('applications and device hints remain separate, and generic browser signatures never become an attributed station website', () => {
  for (const [agent, platform, device] of [
    ['TuneIn Radio/31 Android', 'tunein', 'android'], ['RadioGarden/4.1 (iPhone)', 'radio-garden', 'iphone'],
    ['Zeno.FM/1.0 Android', 'zeno', 'android'], ['VLC/3.0.21 (Windows NT 10.0)', 'vlc', 'windows'],
    ['iTunes/12.13 (Macintosh; Mac OS X)', 'itunes', 'macos'], ['Winamp/5.0', 'winamp', null],
    ['foobar2000/2.0', 'foobar2000', null], ['AIMP/5.0', 'aimp', null], ['Audacious/4.0 Linux', 'audacious', 'linux'],
    ['mpv/0.37', 'mpv', null], ['NSPlayer/12.0', 'windows-media-player', null], ['QuickTime/7.0', 'quicktime', null],
    ['Sonos/80.0', 'sonos', 'smart-speaker'], ['Alexa/2.0', 'alexa', 'smart-speaker'],
    ['Google Home/1.0', 'google-home', 'smart-speaker'], ['CrKey/1.56', 'chromecast', null],
    ['Mozilla/5.0 (X11; Linux x86_64) Firefox/132.0', 'web-browser', 'linux'],
    ['Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', null, 'ipad'],
    ['Mozilla/5.0', null, null], ['RadioClient/private-provider-name', null, null],
    ['https://rayanfm.net', null, null], ['', null, null], [null, null, null],
  ]) {
    const result = classifyRadioListener(agent);
    assert.equal(result.platform?.key || null, platform, agent);
    assert.equal(result.device?.key || null, device, agent);
  }
});

test('only valid ISO countries are mapped, while unknown geography and missing user-agents stay explicit', async () => {
  const get = createRadioListeners({ logger: silent, fetchImpl: async () => json(page([
    row({ country_code: 'GB', agent: null }), row({ country_code: 'none', agent: '' }), row({ country_code: 'EU', agent: null }),
    row({ country_code: 'UK', agent: null }), row({ country_code: 'ZZ', agent: null }), row({ country_code: null, agent: null }),
  ])) });
  const report = await get(env);
  assert.deepEqual(report.countries, [{ code: 'GB', name: 'United Kingdom', listeners: 1 }]);
  assert.equal(report.unknownCountryListeners, 5);
  assert.equal(report.unknownPlatformListeners, 6);
  assert.equal(report.unknownDeviceListeners, 6);
});

test('complete pagination counts current connections, including multiple connections from the same IP, without following provider URLs', async () => {
  const urls = [];
  const get = createRadioListeners({ logger: silent, fetchImpl: async url => {
    urls.push(url);
    const number = new URL(url).searchParams.get('page');
    return json(number === '1'
      ? page([row(), row()], { pages: '2', total: '3', next: 'https://evil.example/?auth=steal' })
      : page([row()], { page: '2', pages: '2', total: '3' }));
  } });
  const report = await get(env);
  assert.equal(report.availability, 'available');
  assert.equal(report.totalListeners, 3);
  assert.deepEqual(report.countries, [{ code: 'SY', name: 'Syria', listeners: 3 }]);
  assert.deepEqual(urls, [origin + '?page=1', origin + '?page=2']);
});

test('valid empty snapshots are genuine zeroes, while incomplete, changing and oversized snapshots never invent a total', async () => {
  for (const pages of [0, 1]) {
    const report = await createRadioListeners({ logger: silent, fetchImpl: async () => json(page([], { pages })) })(env);
    assert.equal(report.availability, 'available');
    assert.equal(report.totalListeners, 0);
    assert.equal(report.unknownCountryListeners, 0);
  }
  for (const [responses, reason] of [
    [[page([row()], { total: 2 })], 'incomplete_snapshot'],
    [[page([row()], { pages: 2, total: 2 }), page([row()], { page: 2, pages: 2, total: 3 })], 'incomplete_snapshot'],
    [[page([row()], { pages: 2, total: 2 }), page([row()], { page: 1, pages: 2, total: 2 })], 'incomplete_snapshot'],
    [[page([row()], { pages: 2, total: 2 }), page([], { page: 2, pages: 2, total: 2 })], 'incomplete_snapshot'],
    [[page([row()], { pages: 2, total: 1 }), page([row()], { page: 2, pages: 2, total: 1 })], 'incomplete_snapshot'],
    [[page([], { pages: 2, total: 0 })], 'incomplete_snapshot'],
    [[page([row()], { pages: 21 })], 'capacity_exceeded'],
    [[page([row()], { total: 1001 })], 'capacity_exceeded'],
    [[page([row()], { total: -1 })], 'invalid_response'],
    [[page([row()], { total: 1.5 })], 'invalid_response'],
    [[page([null])], 'invalid_response'],
  ]) {
    let index = 0;
    const report = await createRadioListeners({ logger: silent, fetchImpl: async () => json(responses[index++]) })(env);
    unavailable(report);
    assert.equal(report.reason, reason);
  }
});

test('the twenty-page, thousand-connection boundary is accepted with bounded read-only requests', async () => {
  let calls = 0;
  const get = createRadioListeners({ logger: silent, fetchImpl: async url => {
    calls++;
    return json(page(Array.from({ length: 50 }, () => row()), { page: Number(new URL(url).searchParams.get('page')), pages: 20, total: 1000 }));
  } });
  const report = await get(env);
  assert.equal(report.availability, 'available');
  assert.equal(report.totalListeners, 1000);
  assert.equal(calls, 20);
});

test('fresh caches coalesce, return isolated copies, expire at sixty seconds and separate rotated credentials', async () => {
  let now = Date.UTC(2026, 10, 22, 18);
  const keys = [];
  const get = createRadioListeners({ logger: silent, now: () => now, fetchImpl: async (_url, options) => {
    keys.push(options.headers.Authorization);
    return json(page([row()]));
  } });
  const reports = await Promise.all([get(env), get(env), get(env)]);
  assert.equal(keys.length, 1);
  reports[0].countries[0].listeners = 99;
  assert.equal(reports[1].countries[0].listeners, 1);
  assert.equal((await get(env)).countries[0].listeners, 1);
  now += 59999;
  await get(env);
  assert.equal(keys.length, 1);
  now++;
  await get(env);
  assert.equal(keys.length, 2);
  await get({ MEDIACP_API_KEY: 'rotated-private-key' });
  assert.equal(keys.length, 3);
  assert.equal(keys[2], 'Bearer rotated-private-key');
  assert.equal((await get({})).availability, 'not_configured');
  assert.equal(keys.length, 3);
});

test('each shared listener refresh retains its owner context, while warm reads add no background work', async () => {
  let now = Date.UTC(2026, 10, 22, 18);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  let calls = 0;
  const get = createRadioListeners({ logger: silent, now: () => now, fetchImpl: async () => {
    calls++;
    started();
    await gate;
    return json(page([row()]));
  } });
  const retained = [];
  const owner = { waitUntil(promise) { assert.equal(this, owner); retained.push(promise); } };
  const laterRetained = [];
  const follower = { waitUntil(promise) { assert.equal(this, follower); laterRetained.push(promise); } };

  const first = get(env, owner);
  await ready;
  assert.equal(retained.length, 1);
  const second = get(env, follower);
  release();
  const [one, two] = await Promise.all([first, second]);
  assert.deepEqual(one, two);
  assert.deepEqual(await retained[0], one);
  assert.equal(laterRetained.length, 0);
  assert.equal(calls, 1);

  await get(env, follower);
  assert.equal(laterRetained.length, 0);
  now += 60000;
  await get(env, follower);
  assert.equal(laterRetained.length, 1);
  await laterRetained[0];
  assert.equal(calls, 2);
});

test('retained listener failures settle safely, clear the shared refresh and preserve explicit unavailable reports', async () => {
  let fails = true;
  let calls = 0;
  const get = createRadioListeners({ logger: silent, fetchImpl: async () => {
    calls++;
    if (fails) throw new Error('private-provider-detail');
    return json(page([row()]));
  } });
  const retained = [];
  const context = { waitUntil(promise) { assert.equal(this, context); retained.push(promise); } };
  const failure = await get(env, context);
  unavailable(failure);
  assert.equal(failure.reason, 'provider_unavailable');
  assert.equal(retained.length, 1);
  assert.deepEqual(await retained[0], failure);

  fails = false;
  assert.equal((await get(env)).availability, 'available');
  assert.equal(calls, 2);
  assert.equal(retained.length, 1);
  assert.equal((await get({}, context)).reason, 'api_key_required');
  assert.equal(retained.length, 1);
  assert.equal(calls, 2);
});

test('only complete sanitized snapshots younger than two minutes can survive a transient outage, without resetting their date', async () => {
  let now = Date.UTC(2026, 10, 22, 18);
  let fails = false;
  const logs = [];
  const get = createRadioListeners({ logger: { error: value => logs.push(value) }, now: () => now, fetchImpl: async () => {
    if (fails) throw new Error('private-error-ip-192.0.2.1-' + key);
    return json(page([row()]));
  } });
  const initial = await get(env);
  now += 60000;
  fails = true;
  const stale = await get(env);
  assert.equal(stale.availability, 'available');
  assert.equal(stale.stale, true);
  assert.equal(stale.updatedAt, initial.updatedAt);
  assert.equal(stale.reason, 'provider_unavailable');
  now += 60000;
  unavailable(await get(env));
  assert.equal(JSON.stringify(logs).includes(key), false);
  assert.equal(JSON.stringify(logs).includes('192.0.2.1'), false);
});

test('missing or malformed keys never reach MediaCP, and revoked credentials invalidate earlier cached snapshots', async () => {
  let now = 1000000;
  let status = 200;
  let calls = 0;
  const get = createRadioListeners({ logger: silent, now: () => now, fetchImpl: async () => { calls++; return json(page([row()]), status); } });
  for (const bad of [undefined, null, '']) assert.equal((await get({ MEDIACP_API_KEY: bad })).reason, 'api_key_required');
  for (const bad of [42, 'token\nheader', ' token', 'a'.repeat(513)]) assert.equal((await get({ MEDIACP_API_KEY: bad })).reason, 'invalid_api_key');
  assert.equal(calls, 0);
  await get(env);
  now += 60000;
  status = 403;
  const revoked = await get(env);
  unavailable(revoked);
  assert.equal(revoked.reason, 'invalid_api_key');
  status = 502;
  unavailable(await get(env));
});

test('redirects, non-JSON, malformed, oversized and unsafe provider data cannot become a successful report', async () => {
  for (const response of [
    new Response(null, { status: 302, headers: { Location: 'https://evil.example' } }),
    new Response('<html>private-login</html>', { headers: { 'Content-Type': 'text/html' } }),
    new Response('{broken', { headers: { 'Content-Type': 'application/json' } }),
    json(page([row()]), 200, { 'Content-Length': String(2 * 1024 * 1024 + 1) }),
    new Response(new Uint8Array([0xff]), { headers: { 'Content-Type': 'application/json' } }),
    json(page([row({ agent: 'a'.repeat(4097) })])), json(page([row({ agent: 'private\nua' })])),
    json(page([row({ country_code: { private: 'ip' } })])),
    new Response(' '.repeat(2 * 1024 * 1024 + 1), { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    const report = await createRadioListeners({ logger: silent, fetchImpl: async () => response })(env);
    unavailable(report);
  }
});

test('the bounded deadline covers stalled fetches and stalled response bodies without false zero listeners', async () => {
  for (const stalled of ['fetch', 'body']) {
    let timeout;
    let cleared = false;
    let signal;
    const get = createRadioListeners({ logger: silent,
      setTimer: callback => { timeout = callback; return 1; }, clearTimer: () => { cleared = true; },
      fetchImpl: async (_url, options) => {
        signal = options.signal;
        if (stalled === 'fetch') return new Promise(() => {});
        return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('{"data":[')); } }), { headers: { 'Content-Type': 'application/json' } });
      },
    });
    const pending = get(env);
    // Credential hashing precedes the provider operation.
    while (!timeout) await new Promise(resolve => globalThis.setTimeout(resolve, 0));
    timeout();
    const report = await pending;
    unavailable(report);
    assert.equal(report.reason, 'provider_timeout');
    assert.equal(signal.aborted, true);
    assert.equal(cleared, true);
  }
});

test('SHOUTcast uses its fixed private endpoint and offline numeric-host geography while discarding raw listener details', async () => {
  const password = 'private-shoutcast-test-only';
  const lookups = [];
  const requests = [];
  const logs = [];
  const get = createRadioListeners({
    logger: { error: value => logs.push(value) },
    countryLookup: async () => ({ databaseDate: '2026-12-01', countryForAddress(address) {
      lookups.push(address);
      return address === '8.8.8.8' ? 'US' : address === '2001:4860:4860::8888' ? 'GB' : null;
    } }),
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return json([
        { hostname: '8.8.8.8', useragent: 'VLC/3.0 Windows', uid: 'private-uid', xff: '1.1.1.1', referer: 'https://private-referrer.example' },
        { hostname: '2001:4860:4860::8888', useragent: 'TuneIn Radio Android', connecttime: 'private-time' },
        { hostname: '8.8.8.8', useragent: 'VLC/3.0 Windows' },
        { hostname: 'customer.example.com', xff: '8.8.8.8', useragent: '' },
        { hostname: '999.1.2.3', xff: '8.8.8.8' },
        { hostname: '127.0.0.1', useragent: 'unknown/private-player' },
      ]);
    },
  });
  const report = await get({ SHOUTCAST_SOURCE_PASSWORD: password });
  assert.equal(report.source, 'shoutcast');
  assert.equal(report.countrySource, 'dbip-lite');
  assert.equal(report.countryDatabaseDate, '2026-12-01');
  assert.equal(report.totalListeners, 6, 'multiple connections from one address remain distinct');
  assert.deepEqual(report.countries, [{ code: 'US', name: 'United States', listeners: 2 }, { code: 'GB', name: 'United Kingdom', listeners: 1 }]);
  assert.equal(report.unknownCountryListeners, 3);
  assert.equal(report.unknownPlatformListeners, 3);
  assert.equal(report.unknownDeviceListeners, 3);
  assert.deepEqual(lookups, ['8.8.8.8', '2001:4860:4860::8888', '8.8.8.8', '127.0.0.1']);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, SHOUTCAST_LISTENERS_URL);
  assert.equal(requests[0].options.method, 'GET');
  assert.equal(requests[0].options.headers.Authorization, 'Basic ' + globalThis.btoa('admin:' + password));
  assert.equal(requests[0].options.redirect, 'manual');
  const serialized = JSON.stringify({ report, logs });
  for (const value of [password, '8.8.8.8', '2001:4860', '127.0.0.1', 'private-uid', 'private-time', 'private-referrer', 'customer.example.com', 'VLC/3.0', 'unknown/private-player', 'xff', 'hostname', 'useragent']) assert.equal(serialized.includes(value), false, value);
});

test('MediaCP configuration takes precedence over SHOUTcast without loading geography or using fallback credentials', async () => {
  let calls = 0;
  const get = createRadioListeners({ logger: silent,
    countryLookup: async () => { throw new Error('MediaCP must not need the offline database'); },
    fetchImpl: async (url, options) => { calls++; assert.equal(url, origin + '?page=1'); assert.equal(options.headers.Authorization, 'Bearer ' + key); return json(page([row()])); },
  });
  assert.equal((await get({ ...env, SHOUTCAST_SOURCE_PASSWORD: 'private-fallback' })).source, 'mediacp');
  assert.equal(calls, 1);
});

test('SHOUTcast snapshots respect empty, capacity, cache, credential rotation, rejection and offline-database failure boundaries', async () => {
  let now = Date.parse('2026-12-02T00:00:00Z');
  let body = [];
  let status = 200;
  let geoReady = true;
  const calls = [];
  const logs = [];
  const get = createRadioListeners({ logger: { error: value => logs.push(value) }, now: () => now,
    countryLookup: async () => {
      if (!geoReady) throw new Error('private country database detail');
      return { databaseDate: '2026-12-01', countryForAddress: () => null };
    },
    fetchImpl: async (url, options) => { calls.push({ url, header: options.headers.Authorization }); return json(body, status); },
  });
  const env = { SHOUTCAST_SOURCE_PASSWORD: 'private-shoutcast-one' };
  const empty = await get(env);
  assert.equal(empty.totalListeners, 0);
  assert.equal(empty.unknownCountryListeners, 0);
  await get(env);
  assert.equal(calls.length, 1);
  now += 60000;
  body = Array.from({ length: 1000 }, () => ({ hostname: '192.0.2.1', useragent: 'VLC' }));
  assert.equal((await get(env)).totalListeners, 1000);
  assert.equal((await get({ SHOUTCAST_SOURCE_PASSWORD: 'private-shoutcast-two' })).totalListeners, 1000);
  assert.equal(calls.length, 3);
  now += 60000;
  status = 403;
  const revoked = await get(env);
  unavailable(revoked);
  assert.equal(revoked.reason, 'invalid_api_key');
  assert.equal(revoked.source, 'shoutcast');
  status = 200;
  body.push(body[0]);
  assert.equal((await get(env)).reason, 'capacity_exceeded');
  body = [];
  assert.equal((await get(env)).totalListeners, 0);
  now += 60000;
  geoReady = false;
  const stale = await get(env);
  assert.equal(stale.stale, true);
  assert.equal(stale.reason, 'country_database_unavailable');
  now += 60000;
  const unavailableGeo = await get(env);
  unavailable(unavailableGeo);
  assert.equal(unavailableGeo.reason, 'country_database_unavailable');
  assert.equal(unavailableGeo.countryDatabaseDate, null);
  for (const value of ['private-shoutcast-one', 'private-shoutcast-two', '192.0.2.1', 'private country database detail']) assert.equal(JSON.stringify(logs).includes(value), false);
});
