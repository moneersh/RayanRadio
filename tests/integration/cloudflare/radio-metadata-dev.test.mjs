import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { setImmediate as nextTick } from 'node:timers/promises';
import { radioMetadataDev } from '../../../config/radio-metadata-dev.mjs';
import { createRadioStatus } from '../../../server/cms/radio.mjs';
import { createRadioMetadata } from '../../../server/cms/radio-metadata.mjs';

const clock = Date.parse('2026-12-20T06:00:00.000Z');
const now = () => clock;
const endpoint = '/api/radio/metadata';
const statsUrl = 'https://broadcast.shoutstream.co.uk:8078/stats?sid=1&json=1';
const historyUrl = 'https://broadcast.shoutstream.co.uk/json/stream/8078';
const statusUrl = 'https://admin.rayanfm.net/api/radio/status';
const json = (value, status = 200, headers = {}) => new globalThis.Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});
const publicStatus = (changes = {}) => ({
  station: 'Rayan FM', online: true, currentListeners: 11, currentSong: 'Programme', activeSource: null,
  updatedAt: new Date(clock).toISOString(), stale: false, ...changes,
});
const metadata = {
  station: 'Rayan FM', online: true, currentSong: 'Programme', currentListeners: 37,
  bitrateKbps: 128, format: 'audio/aacp', sampleRateHz: 44100, coverArt: null, trackHistory: [],
  updatedAt: new Date(clock).toISOString(), stale: false, historyUpdatedAt: null, historyStale: true,
};
const modules = {
  '/server/cms/radio.mjs': { createRadioStatus },
  '/server/cms/radio-metadata.mjs': { createRadioMetadata },
};

function harness({ fetcher = async () => json(publicStatus()), loadModule, enabled = true } = {}) {
  let middleware;
  const loads = [];
  radioMetadataDev({ enabled, fetcher, now }).configureServer({
    middlewares: { use(handler) { middleware = handler; } },
    async ssrLoadModule(id) {
      loads.push(id);
      return loadModule ? loadModule(id) : {
        '/server/cms/radio.mjs': { createRadioStatus: () => () => {} },
        '/server/cms/radio-metadata.mjs': { createRadioMetadata: () => async () => ({ ...metadata, private: 'must-not-leak' }) },
      }[id];
    },
  });
  const invoke = (url = endpoint, method = 'GET') => {
    const request = Object.assign(new EventEmitter(), { url, method, aborted: false });
    const response = Object.assign(new EventEmitter(), { destroyed: false, writableEnded: false });
    let finish;
    const completed = new Promise(resolve => { finish = resolve; });
    response.writeHead = (status, headers) => { response.status = status; response.headers = headers; };
    response.end = body => { response.body = JSON.parse(body); response.writableEnded = true; response.emit('close'); finish(); };
    let next = 0;
    if (middleware) middleware(request, response, () => { next++; });
    else next++;
    return { request, response, completed, next };
  };
  return { invoke, loads, middleware: () => middleware };
}

test('local metadata handles only its exact public route and explicit Worker overrides pass through', async () => {
  const f = harness();
  for (const url of ['/api/radio/status', '/api/radio/countries', '/api/radio/metadata/extra', '/api/admin/analytics/radio']) {
    assert.equal(f.invoke(url).next, 1);
  }
  for (const [url, method, status, error] of [
    [endpoint, 'POST', 405, 'method_not_allowed'],
    [endpoint + '?url=https://other.example', 'GET', 400, 'invalid_query'],
  ]) {
    const request = f.invoke(url, method);
    await request.completed;
    assert.equal(request.response.status, status);
    assert.deepEqual(request.response.body, { error });
    assert.equal(request.response.headers['Cache-Control'], 'no-store');
  }
  assert.equal(f.loads.length, 0);
  assert.equal(harness({ enabled: false }).invoke().next, 1);
});

test('a localhost metadata request uses checkout normalizers and public counts without needing the missing deployed route', async () => {
  let visibleCount = 11;
  const calls = [];
  const fetcher = async (input, options) => {
    const url = String(input);
    calls.push({ url, options });
    if (url === statsUrl) return json({ streamstatus: 1, currentlisteners: 37, songtitle: 'Programme', bitrate: 128, content: 'audio/aacp', samplerate: 44100 });
    if (url === historyUrl) return json({ status: true, nowplaying: 'Programme', coverart: 'https://broadcast.shoutstream.co.uk/cover.jpg', trackhistory: ['Earlier programme'] });
    assert.equal(url, statusUrl);
    assert.equal(options.headers.Origin, 'https://rayanfm.net');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual');
    return json(publicStatus({ currentListeners: visibleCount }));
  };
  const f = harness({ fetcher, loadModule: id => modules[id] });
  const server = createServer((request, response) => f.middleware()(request, response, () => { response.statusCode = 404; response.end(); }));
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    const first = await globalThis.fetch(origin + endpoint);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'no-store');
    const value = await first.json();
    assert.equal(value.currentListeners, 11, 'Raw source counts must not bypass public visibility/estimation');
    assert.equal(value.currentSong, 'Programme');
    assert.equal(value.bitrateKbps, 128);
    assert.equal(value.sampleRateHz, 44100);
    assert.deepEqual(value.trackHistory, ['Earlier programme']);
    visibleCount = null;
    const second = await globalThis.fetch(origin + endpoint);
    assert.equal((await second.json()).currentListeners, null);
    assert.equal(calls.filter(call => call.url === statsUrl).length, 1, 'The checkout reader retains its statistics cache');
    assert.equal(calls.filter(call => call.url === historyUrl).length, 1, 'The checkout reader retains its history cache');
    assert.equal(calls.filter(call => call.url === statusUrl).length, 2, 'Visibility is reconsidered on every local response');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test('hidden, stale, invalid and unavailable public counts remain null without hiding good metadata', async () => {
  const replies = [
    () => json(publicStatus({ currentListeners: null })),
    () => json(publicStatus({ currentListeners: 0 })),
    () => json(publicStatus({ stale: true })),
    () => json(publicStatus({ online: false })),
    () => json(publicStatus({ updatedAt: new Date(clock - 120000).toISOString() })),
    () => json(publicStatus({ updatedAt: new Date(clock + 31000).toISOString() })),
    () => json(publicStatus({ currentListeners: '11' })),
    () => json(publicStatus({ station: 'Another station' })),
    () => json({ private: 'provider detail' }, 404),
    () => new globalThis.Response('not-json'),
    () => new globalThis.Response('x'.repeat(16385), { headers: { 'Content-Type': 'application/json' } }),
  ];
  for (const [index, reply] of replies.entries()) {
    const f = harness({ fetcher: async () => reply() });
    const request = f.invoke();
    await request.completed;
    assert.equal(request.response.status, 200);
    assert.equal(request.response.body.currentListeners, index === 1 ? 0 : null);
    assert.equal(request.response.body.currentSong, 'Programme');
    assert.equal(Object.hasOwn(request.response.body, 'private'), false);
    assert.equal(request.request.listenerCount('aborted'), 0);
    assert.equal(request.response.listenerCount('close'), 0);
  }
});

test('source edits replace cached factories and provider errors expose only safe JSON', async () => {
  let factoryCount = 0;
  let metadataFactory = () => { factoryCount++; return async () => metadata; };
  const statusFactory = () => () => {};
  const f = harness({ loadModule: id => id.endsWith('/radio.mjs')
    ? { createRadioStatus: statusFactory } : { createRadioMetadata: metadataFactory } });
  for (let i = 0; i < 2; i++) await f.invoke().completed;
  assert.equal(factoryCount, 1);
  metadataFactory = () => { factoryCount++; return async () => { throw new Error('private provider detail'); }; };
  const failed = f.invoke();
  await failed.completed;
  assert.equal(factoryCount, 2);
  assert.equal(failed.response.status, 502);
  assert.deepEqual(failed.response.body, { error: 'radio_metadata_unavailable' });
});

test('a count request timeout leaves station metadata available and cleans its timers', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = harness({ fetcher: async (_url, options) => new Promise((_, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('count timed out')), { once: true });
  }) });
  const request = f.invoke();
  await nextTick();
  t.mock.timers.tick(4000);
  await request.completed;
  assert.equal(request.response.status, 200);
  assert.equal(request.response.body.currentListeners, null);
  t.mock.timers.reset();
});

test('disconnecting a local request aborts its public count read and removes request listeners', async () => {
  let started;
  const pending = new Promise(resolve => { started = resolve; });
  let signal;
  const f = harness({ fetcher: async (_url, options) => {
    signal = options.signal;
    started();
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  } });
  const request = f.invoke();
  await pending;
  request.response.destroyed = true;
  request.response.emit('close');
  await nextTick();
  assert.equal(signal.aborted, true);
  assert.equal(request.response.body, undefined);
  assert.equal(request.request.listenerCount('aborted'), 0);
  assert.equal(request.response.listenerCount('close'), 0);
});
