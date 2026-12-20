import assert from 'node:assert/strict';
import process from 'node:process';
import test from 'node:test';
import { checkRadioMetadata } from '../../../scripts/radio/check-metadata';
import { SHOUTSTREAM_LINKS } from '../../../src/features/radio/config/shoutstream';

const at = Date.parse('2026-12-20T12:00:00.000Z');
const fixture = () => ({
  station: 'Rayan FM', online: true, currentSong: 'Current broadcast', currentListeners: 102,
  bitrateKbps: 128, format: 'audio/aacp', sampleRateHz: 44100, coverArt: 'https://broadcast.shoutstream.co.uk:2020/cover.jpg',
  trackHistory: ['Earlier broadcast'], updatedAt: new Date(at).toISOString(), stale: false,
  historyUpdatedAt: new Date(at - 20000).toISOString(), historyStale: false,
});
const headers = (options?: RequestInit) => ({
  'Content-Type': 'application/json; charset=utf-8', Vary: 'Origin',
  'Access-Control-Allow-Origin': new Headers(options?.headers).get('Origin') || '',
});
const response = (value: unknown, options?: RequestInit) => new Response(JSON.stringify(value), {headers: headers(options)});
const check = (fetcher: typeof fetch, timeoutMs = 1000) => checkRadioMetadata({fetcher, now: () => at, timeoutMs,
  transportOrigin: new URL(SHOUTSTREAM_LINKS.publicMetadata).origin});
const publicContentOrigin = 'https://rayan-fm-public-content.rayanfm902.workers.dev';

test('checks the complete deployed metadata contract for both browser origins using credential-free bounded GETs', async () => {
  const calls: {url: string; options?: RequestInit}[] = [];
  const result = await check(async (url, options) => {
    calls.push({url: String(url), options});
    return response(fixture(), options);
  });
  assert.equal(result.checks.length, 2);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(calls.map(call => new Headers(call.options?.headers).get('Origin')), ['https://rayanfm.net', 'https://www.rayanfm.net']);
  for (const {url, options} of calls) {
    assert.equal(url, SHOUTSTREAM_LINKS.publicMetadata);
    assert.equal(options?.method, 'GET');
    assert.equal(options?.credentials, 'omit');
    assert.equal(options?.redirect, 'manual');
    assert.equal(options?.cache, 'no-store');
    assert.equal(new Headers(options?.headers).get('Accept'), 'application/json');
    assert.equal(options?.signal?.aborted, true, 'controller is cleaned up after each check');
  }
});

test('uses the explicitly configured public-content transport with both original browser origins', async () => {
  const calls: {url: string; options?: RequestInit}[] = [];
  const result = await checkRadioMetadata({transportOrigin: publicContentOrigin, now: () => at, fetcher: async (url, options) => {
    calls.push({url: String(url), options});
    return response(fixture(), options);
  }});
  assert.deepEqual(result.failures, []);
  assert.deepEqual(calls.map(call => call.url), [
    `${publicContentOrigin}/api/radio/metadata`, `${publicContentOrigin}/api/radio/metadata`,
  ]);
  assert.deepEqual(calls.map(call => new Headers(call.options?.headers).get('Origin')), ['https://rayanfm.net', 'https://www.rayanfm.net']);
  assert.ok(calls.every(call => call.options?.credentials === 'omit' && call.options.redirect === 'manual'));
  assert.ok(result.checks.every(item => item.name.includes('transport rayan-fm-public-content.rayanfm902.workers.dev')));
  assert.equal(SHOUTSTREAM_LINKS.publicMetadata, 'https://admin.rayanfm.net/api/radio/metadata');
});

test('configured transport still requires the full contract and verified CORS and never retries another endpoint', async () => {
  for (const invalid of ['basic-status', 'wrong-origin', 'denied']) {
    const calls: string[] = [];
    const result = await checkRadioMetadata({transportOrigin: publicContentOrigin, now: () => at, fetcher: async (url, options) => {
      calls.push(String(url));
      if (invalid === 'denied') return new Response('denied', {status:403});
      if (invalid === 'wrong-origin') return new Response(JSON.stringify(fixture()), {
        headers:{...headers(options), 'Access-Control-Allow-Origin':'https://other.example'},
      });
      return response({station:'Rayan FM', online:true, currentSong:'Current broadcast', currentListeners:102,
        activeSource:null, updatedAt:new Date(at).toISOString(), stale:false}, options);
    }});
    assert.equal(result.failures.length, 2);
    assert.deepEqual(calls, [`${publicContentOrigin}/api/radio/metadata`, `${publicContentOrigin}/api/radio/metadata`]);
  }
});

test('defaults to the public CMS and reads the explicit CI transport setting without changing browser configuration', async () => {
  const previous = process.env.RADIO_METADATA_CHECK_ORIGIN;
  try {
    for (const configured of [undefined, publicContentOrigin]) {
      if (configured === undefined) delete process.env.RADIO_METADATA_CHECK_ORIGIN;
      else process.env.RADIO_METADATA_CHECK_ORIGIN = configured;
      const calls: string[] = [];
      const result = await checkRadioMetadata({now: () => at, fetcher: async (url, options) => {
        calls.push(String(url));
        return response(fixture(), options);
      }});
      assert.deepEqual(result.failures, []);
      const endpoint = configured ? `${configured}/api/radio/metadata` : SHOUTSTREAM_LINKS.publicMetadata;
      assert.deepEqual(calls, [endpoint, endpoint]);
    }
  } finally {
    if (previous === undefined) delete process.env.RADIO_METADATA_CHECK_ORIGIN;
    else process.env.RADIO_METADATA_CHECK_ORIGIN = previous;
  }
});

test('rejects unapproved or non-origin transport settings before sending any request', async () => {
  for (const origin of ['', 'http://admin.rayanfm.net', 'https://other.example',
    'https://private:password@admin.rayanfm.net', `${publicContentOrigin}/api/radio/metadata`,
    `${publicContentOrigin}?private=value`, `${publicContentOrigin}#private`, `${publicContentOrigin}//`,
    'https://rayanfm.net\\@other.example', ` ${publicContentOrigin}`]) {
    let calls = 0;
    const result = await checkRadioMetadata({transportOrigin: origin, fetcher: async () => { calls++; throw new Error('must not fetch'); }});
    assert.equal(calls, 0);
    assert.equal(result.failures.length, 1);
    assert.match(result.failures[0].detail, /^Invalid metadata check origin/);
    assert.ok(!JSON.stringify(result).includes('password'));
    assert.ok(!JSON.stringify(result).includes('private'));
  }
});

test('accepts offline stations, hidden or genuine zero counts, and genuinely absent optional provider fields', async () => {
  for (const count of [null, 0, 27]) {
    const data = {...fixture(), online: false, currentSong: null, currentListeners: count, bitrateKbps: null,
      format: null, sampleRateHz: null, coverArt: null, trackHistory: [], historyUpdatedAt: null, historyStale: true};
    const result = await check(async (_url, options) => response(data, options));
    assert.deepEqual(result.failures, []);
    assert.ok(result.checks.every(item => item.detail.includes('station offline')));
  }
  assert.deepEqual((await check(async (_url, options) => response({...fixture(), stale: true, historyStale: true}, options))).failures, []);
});

test('rejects missing or redirected metadata routes without following a redirect or falling back to basic status', async () => {
  for (const status of [404, 301, 302, 503]) {
    const urls: string[] = [];
    const result = await check(async (url, options) => {
      urls.push(String(url));
      return new Response('{"error":"not_found"}', {status, headers: {...headers(options), Location:'https://untrusted.example/'}});
    });
    assert.equal(result.failures.length, 2);
    assert.ok(result.failures.every(item => item.detail.includes(`HTTP ${status}`)));
    assert.deepEqual(urls, [SHOUTSTREAM_LINKS.publicMetadata, SHOUTSTREAM_LINKS.publicMetadata]);
  }
  const full = fixture();
  const basic = {station: full.station, online: full.online, currentSong: full.currentSong,
    currentListeners: full.currentListeners, updatedAt: full.updatedAt, stale: full.stale};
  const result = await check(async (_url, options) => response({...basic, activeSource: null}, options));
  assert.equal(result.failures.length, 2);
  assert.ok(result.failures.every(item => item.detail.includes('full public contract')));
});

test('requires browser-readable JSON with exact website CORS and Vary headers', async () => {
  for (const change of [
    {'Content-Type':'text/html'}, {'Access-Control-Allow-Origin':'*'}, {'Access-Control-Allow-Origin':'https://other.example'}, {Vary:'Accept'},
  ]) {
    const result = await check(async (_url, options) => new Response(JSON.stringify(fixture()), {headers: {...headers(options), ...change}}));
    assert.equal(result.failures.length, 2);
  }
});

test('fails edge challenges with safe diagnostics instead of describing them as a missing deployment', async () => {
  let canceled = 0;
  const result = await check(async () => new Response(new ReadableStream({ cancel() { canceled++; } }), {
    status: 403, headers: {'Content-Type':'text/html', 'cf-mitigated':'challenge', 'cf-ray':'a6ccd77d8b6cccf6-ORD'},
  }));
  assert.equal(result.failures.length, 2);
  assert.equal(canceled, 2);
  assert.ok(result.failures.every(item => item.detail.includes('HTTP 403 with a Cloudflare challenge')));
  assert.ok(result.failures.every(item => item.detail.includes('CF-Ray: a6ccd77d8b6cccf6-ORD')));
  assert.ok(result.failures.every(item => !item.detail.includes('route must be deployed')));
  assert.ok(result.checks.every(item => !item.ok));

  for (const contentType of ['application/json', 'text/html']) {
    const denied = await check(async () => new Response('private-body', {
      status: 403, headers: {'Content-Type':contentType, 'cf-ray':'private-header-value'},
    }));
    assert.equal(denied.failures.length, 2);
    assert.ok(denied.failures.every(item => item.detail.includes('HTTP 403')));
    assert.ok(denied.failures.every(item => !item.detail.includes('route must be deployed')));
    assert.ok(!JSON.stringify(denied).includes('private'));
  }
});

test('rejects malformed, expired, private, or inconsistent normalized payloads without logging their contents', async () => {
  const privateText = 'private-password-and-track-title';
  for (const change of [
    {station: privateText}, {privateField: privateText}, {currentListeners: -1}, {bitrateKbps: '128'}, {sampleRateHz: 1.5},
    {trackHistory: [privateText], historyUpdatedAt: null}, {trackHistory:Array(11).fill(privateText)},
    {updatedAt:new Date(at - 120000).toISOString()}, {updatedAt:new Date(at + 31000).toISOString()},
    {updatedAt:'2026-02-31T12:00:00.000Z'}, {coverArt:`https://user:${privateText}@broadcast.shoutstream.co.uk/cover.jpg`},
  ]) {
    const result = await check(async (_url, options) => response({...fixture(), ...change}, options));
    assert.equal(result.failures.length, 2);
    assert.ok(!JSON.stringify(result).includes(privateText));
  }
  const malformed = await check(async (_url, options) => new Response(`{"${privateText}`, {headers:headers(options)}));
  assert.equal(malformed.failures.length, 2);
  assert.ok(!JSON.stringify(malformed).includes(privateText));
  const failed = await check(async () => { throw new Error(privateText); });
  assert.equal(failed.failures.length, 2);
  assert.ok(!JSON.stringify(failed).includes(privateText));
});

test('rejects excessive declared lengths and cancels oversized response streams', async () => {
  let canceled = 0;
  const declared = await check(async (_url, options) => new Response(new ReadableStream({cancel() { canceled++; }}), {
    headers:{...headers(options), 'Content-Length':'65537'},
  }));
  assert.equal(declared.failures.length, 2);
  assert.equal(canceled, 2);
  canceled = 0;
  const streaming = await check(async (_url, options) => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(65537)); }, cancel() { canceled++; },
  }), {headers:headers(options)}));
  assert.equal(streaming.failures.length, 2);
  assert.equal(canceled, 2);
});

test('times out hung fetches even if a fetch implementation ignores AbortSignal', async () => {
  const signals: AbortSignal[] = [];
  const result = await check((_url, options) => {
    signals.push(options!.signal!);
    return new Promise<Response>(() => {});
  }, 5);
  assert.equal(result.failures.length, 2);
  assert.ok(result.failures.every(item => item.detail === 'Metadata request timed out'));
  assert.ok(signals.every(signal => signal.aborted));
});

test('times out and cancels a body that stops arriving', async () => {
  let canceled = 0;
  const result = await check(async (_url, options) => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{')); }, cancel() { canceled++; },
  }), {headers:headers(options)}), 5);
  assert.equal(result.failures.length, 2);
  assert.equal(canceled, 2);
  assert.ok(result.failures.every(item => item.detail === 'Metadata request timed out'));
});
