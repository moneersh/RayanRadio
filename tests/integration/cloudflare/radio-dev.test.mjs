import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setImmediate as nextTick } from 'node:timers/promises';
import { createServer } from 'vite';
import { radioWidgetDev } from '../../../config/radio-widget-dev.mjs';

const root = fileURLToPath(new globalThis.URL('../../../', import.meta.url));
const scheduleUrl = '/api/radio/schedule?start=2026-12-22&end=2026-12-23';

function harness(loadModule, enabled = true) {
  let middleware;
  radioWidgetDev(enabled).configureServer({
    middlewares: { use(handler) { middleware = handler; } }, ssrLoadModule: loadModule,
  });
  return (url, method = 'GET') => {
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
}

test('local radio middleware handles only exact public widget routes and respects disabled overrides', async () => {
  let loads = 0;
  const invoke = harness(async id => {
    loads++;
    assert.equal(id, '/server/cms/radio-widget.mjs');
    return { fetchRadioSchedule: async () => [{ title: 'Current server schedule' }], fetchRadioCountries: async () => ({ countries: [] }) };
  });
  for (const url of ['/api/radio/status', '/api/admin/analytics/radio', '/api/radio/schedule/extra', '/api/staff']) {
    assert.equal(invoke(url).next, 1);
  }
  const disabled = harness(async () => { throw new Error('Unexpected local load'); }, false);
  assert.equal(disabled(scheduleUrl).next, 1);
  assert.equal(disabled('/api/radio/countries').next, 1);
  assert.equal(loads, 0);
  const result = invoke(scheduleUrl);
  await result.completed;
  assert.equal(result.response.status, 200);
  assert.equal(result.response.headers['Cache-Control'], 'no-store');
  assert.deepEqual(result.response.body, [{ title: 'Current server schedule' }]);
  assert.equal(loads, 1);
  assert.equal(result.request.listenerCount('aborted'), 0);
  assert.equal(result.response.listenerCount('close'), 0);
});

test('invalid requests never load backend modules and provider errors return safe JSON', async () => {
  let loads = 0;
  const invoke = harness(async () => { loads++; throw new Error('private provider detail'); });
  for (const [url, method, status, error] of [
    [scheduleUrl, 'POST', 405, 'method_not_allowed'],
    ['/api/radio/countries', 'PUT', 405, 'method_not_allowed'],
    ['/api/radio/countries?source=other', 'GET', 400, 'invalid_query'],
    ['/api/radio/schedule?start=2026-12-22', 'GET', 400, 'invalid_query'],
    [`${scheduleUrl}&source=other`, 'GET', 400, 'invalid_query'],
  ]) {
    const result = invoke(url, method);
    await result.completed;
    assert.equal(result.response.status, status);
    assert.deepEqual(result.response.body, { error });
  }
  assert.equal(loads, 0);
  const result = invoke(scheduleUrl);
  await result.completed;
  assert.equal(result.response.status, 502);
  assert.deepEqual(result.response.body, { error: 'radio_schedule_unavailable' });
  assert.equal(result.response.headers['Cache-Control'], 'no-store');
  const invalidDate = harness(async () => ({
    fetchRadioSchedule: async () => { throw Object.assign(new Error('private detail'), { code: 'radio_schedule_invalid_date', status: 400 }); },
  }))(scheduleUrl);
  await invalidDate.completed;
  assert.equal(invalidDate.response.status, 400);
  assert.deepEqual(invalidDate.response.body, { error: 'radio_schedule_invalid_date' });
});

test('disconnecting a local widget request aborts its upstream operation', async () => {
  let started;
  const pending = new Promise(resolve => { started = resolve; });
  let upstreamSignal;
  const invoke = harness(async () => ({
    fetchRadioSchedule: async (_start, _end, _fetch, signal) => {
      upstreamSignal = signal;
      started();
      await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    },
  }));
  const result = invoke(scheduleUrl);
  await pending;
  result.response.destroyed = true;
  result.response.emit('close');
  await nextTick();
  assert.equal(upstreamSignal.aborted, true);
  assert.equal(result.response.body, undefined);
  assert.equal(result.request.listenerCount('aborted'), 0);
  assert.equal(result.response.listenerCount('close'), 0);
});

test('local Vite HTTP reads use current shared helpers, full Damascus dates and provider country flags', async () => {
  const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'rayan-radio-dev-'));
  const vite = await createServer({
    root, envDir: temporaryDirectory, configFile: false, appType: 'custom', logLevel: 'silent',
    plugins: [radioWidgetDev()], server: { middlewareMode: true, hmr: false },
  });
  const calls = [];
  const provider = async (input, options) => {
    const url = new globalThis.URL(input);
    calls.push({ url, options });
    if (url.pathname === '/controller/Event/332/upcomingEvents') {
      return new globalThis.Response(JSON.stringify([{ id: 1, title: 'Live provider broadcast', start: '2026-12-22T06:00:00+03:00', end: '2026-12-22T07:00:00+03:00' }]));
    }
    return new globalThis.Response('<table><tr><td><img src="/system/misc/geoip/images/gb.png" alt="United Kingdom"></td><td>United Kingdom</td><td>17</td></tr></table>');
  };
  const load = vite.ssrLoadModule.bind(vite);
  vite.ssrLoadModule = async id => {
    const helpers = await load(id);
    return {
      fetchRadioSchedule: (start, end, _fetch, signal) => helpers.fetchRadioSchedule(start, end, provider, signal),
      fetchRadioCountries: (_fetch, signal) => helpers.fetchRadioCountries(provider, signal),
    };
  };
  vite.middlewares.use((_request, response) => { response.statusCode = 418; response.end('proxy fallback'); });
  const http = createHttpServer(vite.middlewares);
  try {
    http.listen(0, '127.0.0.1');
    await once(http, 'listening');
    const origin = `http://127.0.0.1:${http.address().port}`;
    const schedule = await globalThis.fetch(`${origin}${scheduleUrl}`);
    assert.equal(schedule.status, 200);
    assert.equal(schedule.headers.get('cache-control'), 'no-store');
    assert.equal((await schedule.json())[0].title, 'Live provider broadcast');
    assert.equal(calls[0].url.searchParams.get('start'), '2026-12-22T00:00:00+03:00');
    assert.equal(calls[0].url.searchParams.get('end'), '2026-12-23T00:00:00+03:00');
    assert.equal(calls[0].options.credentials, 'omit');
    const countries = await globalThis.fetch(`${origin}/api/radio/countries`);
    assert.deepEqual(await countries.json(), { countries: [{ country: 'United Kingdom', listeners: 17, countryCode: 'gb' }] });
    const invalid = await globalThis.fetch(`${origin}/api/radio/schedule?start=2026-02-29&end=2026-03-01`);
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { error: 'radio_schedule_invalid_date' });
    assert.equal(calls.length, 2);
    const other = await globalThis.fetch(`${origin}/api/radio/status`);
    assert.equal(other.status, 418);
    assert.equal(await other.text(), 'proxy fallback');
  } finally {
    http.closeAllConnections();
    await new Promise(resolve => http.close(resolve));
    await vite.close();
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
