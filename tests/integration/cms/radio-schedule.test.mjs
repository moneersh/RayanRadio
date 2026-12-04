import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRadioSchedule } from '../../../server/cms/radio-schedule.mjs';

const { Response, URL, AbortSignal, queueMicrotask, ReadableStream, setImmediate } = globalThis;
const day = '2026-12-05';
const event = {
  id: 10, event_id: 11, parent_id: 10, title: 'Morning show - BACKUP until upload', type: 'playlist', playlist_id: 1818,
  start: '2026-12-05T10:00:00+03:00', end: '2026-12-05T12:00:00+03:00', recurrence: 'daily',
};
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
});
const code = (expected, status) => error => error.code === expected && error.status === status;

function fixture({ fetchImpl, setTimer, clearTimer } = {}) {
  let clock = Date.parse('2026-12-03T22:30:00Z'); // Already December 4 in Syria.
  let respond = fetchImpl ?? (() => json([event]));
  const calls = [];
  const logs = [];
  const read = createRadioSchedule({
    fetchImpl: async (url, options) => { calls.push({ url, options }); return respond(url, options); },
    now: () => clock, logger: { error: value => logs.push(value) },
    ...(setTimer ? { setTimer } : {}), ...(clearTimer ? { clearTimer } : {}),
  });
  return { read, calls, logs, advance: milliseconds => { clock += milliseconds; }, setResponder: value => { respond = value; } };
}

test('schedule requests use the pinned anonymous HTTPS feed and Syria midnight rather than UTC or browser dates', async () => {
  const f = fixture();
  const report = await f.read(day);
  const { url, options } = f.calls[0];
  const parsed = new URL(url);
  assert.equal(parsed.origin, 'https://broadcast.shoutstream.co.uk');
  assert.equal(parsed.pathname, '/controller/Event/332/upcomingEvents');
  assert.deepEqual([...parsed.searchParams], [['start', day + 'T00:00:00+03:00'], ['end', '2026-12-06T00:00:00+03:00']]);
  assert.equal(options.method, 'GET');
  assert.deepEqual(options.headers, { Accept: 'application/json' });
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'manual');
  assert.ok(options.signal instanceof AbortSignal);
  assert.deepEqual(report, {
    source: 'mediacp', timeZone: 'Asia/Damascus', date: day, updatedAt: '2026-12-03T22:30:00.000Z', stale: false,
    events: [{ id: '11', title: event.title, startsAt: '2026-12-05T07:00:00.000Z', endsAt: '2026-12-05T09:00:00.000Z', type: 'playlist' }],
  });
});

test('dates must be real calendar days within 31 days before and six days after station-local today', async () => {
  const f = fixture({ fetchImpl: () => json([]) });
  for (const date of ['2026-11-03', '2026-12-10']) assert.equal((await f.read(date)).date, date);
  const calls = f.calls.length;
  for (const date of [undefined, null, '', '2026-12-4', '2026-12-04T00:00:00Z', '2026-02-29', '2026-04-31', '2026-13-01', '2026-11-02', '2026-12-11', '9999-12-31']) {
    await assert.rejects(f.read(date), code('radio_schedule_invalid_date', 400));
  }
  assert.equal(f.calls.length, calls);
  // The allowed window advances at Syria midnight, while the UTC date is still December 4.
  f.advance(23 * 3600000);
  assert.equal((await f.read('2026-12-11')).date, '2026-12-11');
  await assert.rejects(f.read('2026-11-03'), code('radio_schedule_invalid_date', 400));
});

test('Syria midnight offsets follow the IANA zone rather than a fixed three-hour assumption', async () => {
  for (const [now, date, suffix] of [
    ['2021-01-15T12:00:00Z', '2021-01-16', '+02:00'],
    ['2021-07-15T12:00:00Z', '2021-07-16', '+03:00'],
  ]) {
    const urls = [];
    const read = createRadioSchedule({ now: () => Date.parse(now), fetchImpl: async url => { urls.push(url); return json([]); } });
    await read(date);
    assert.equal(new URL(urls[0]).searchParams.get('start'), date + 'T00:00:00' + suffix);
  }
});

test('overfetched neighboring occurrences are filtered by absolute overlap, deduplicated, sorted and projected', async () => {
  const f = fixture({ fetchImpl: () => json([
    event,
    { ...event, id: 'old', event_id: 'old', start: '2026-12-04T22:00:00+03:00', end: '2026-12-05T00:00:00+03:00' },
    { ...event, event_id: 'cross-midnight', start: '2026-12-04T23:00:00+03:00', end: '2026-12-05T01:00:00+03:00', type: 'event' },
    { ...event, event_id: 'next-day', start: '2026-12-06T00:00:00+03:00', end: '2026-12-06T02:00:00+03:00' },
    { ...event, password: 'private-password', hostname: '192.0.2.1', nested: { secret: 'private-marker' } },
    { ...event, event_id: 'dj-event', type: 'dj', title: '<script>Plain title</script>', start: '2026-12-05T06:00:00Z', end: '2026-12-05T07:00:00Z' },
  ]) });
  const report = await f.read(day);
  assert.deepEqual(report.events.map(row => row.id), ['cross-midnight', 'dj-event', '11']);
  assert.equal(report.events[1].title, '<script>Plain title</script>');
  for (const row of report.events) assert.deepEqual(Object.keys(row), ['id', 'title', 'startsAt', 'endsAt', 'type']);
  const serialized = JSON.stringify(report);
  for (const value of ['password', 'hostname', '192.0.2.1', 'playlist_id', 'parent_id', 'recurrence', 'private-marker']) assert.equal(serialized.includes(value), false);
});

test('a valid empty provider response stays empty, while a failed first load never becomes an empty calendar', async () => {
  const empty = fixture({ fetchImpl: () => json([]) });
  assert.deepEqual((await empty.read(day)).events, []);
  for (const status of [401, 403, 429, 500]) {
    const f = fixture({ fetchImpl: () => json({ secret: 'private-provider-body' }, status) });
    await assert.rejects(f.read(day), code('radio_schedule_unavailable', 502));
    assert.equal(JSON.stringify(f.logs).includes('private-provider-body'), false);
  }
});

test('fresh cache results are isolated copies and a failed refresh retains only the original bounded stale snapshot', async () => {
  const f = fixture();
  const first = await f.read(day);
  first.events[0].title = 'Caller mutation';
  first.events.length = 0;
  assert.equal((await f.read(day)).events[0].title, event.title);
  assert.equal(f.calls.length, 1);
  f.advance(60000);
  f.setResponder(() => { throw new Error('private-exception-marker'); });
  const stale = await f.read(day);
  assert.equal(stale.stale, true);
  assert.equal(stale.updatedAt, '2026-12-03T22:30:00.000Z');
  assert.equal(stale.events[0].title, event.title);
  f.advance(60000);
  assert.equal((await f.read(day)).stale, true, 'the last success remains available at the 120-second boundary');
  f.advance(1);
  await assert.rejects(f.read(day), code('radio_schedule_unavailable', 502));
  assert.equal(JSON.stringify(f.logs).includes('private-exception-marker'), false);
});

test('concurrent requests for one day share a refresh retained by their request contexts', async () => {
  let finish;
  const f = fixture({ fetchImpl: () => new Promise(resolve => { finish = resolve; }) });
  const retained = [];
  const context = { waitUntil: promise => retained.push(promise) };
  const first = f.read(day, context);
  const second = f.read(day, context);
  assert.equal(f.calls.length, 1);
  assert.equal(retained.length, 2);
  finish(json([event]));
  const results = await Promise.all([first, second, ...retained]);
  assert.deepEqual(results[0], results[1]);
  results[0].events[0].title = 'Different caller';
  assert.equal(results[1].events[0].title, event.title);
});

test('the 16-key cache evicts the least recently used completed day', async () => {
  const f = fixture({ fetchImpl: () => json([]) });
  const dates = Array.from({ length: 17 }, (_, index) => new Date(Date.parse('2026-11-10T00:00:00Z') + index * 86400000).toISOString().slice(0, 10));
  for (const date of dates.slice(0, 16)) await f.read(date);
  await f.read(dates[0]);
  await f.read(dates[16]);
  assert.equal(f.calls.length, 17);
  await f.read(dates[0]);
  assert.equal(f.calls.length, 17, 'recently used day remains cached');
  await f.read(dates[1]);
  assert.equal(f.calls.length, 18, 'oldest untouched day was evicted');
});

test('malformed provider rows, timestamps, controls and unbounded durations cannot become schedule events', async () => {
  for (const change of [
    { title: '' }, { title: 'x'.repeat(501) }, { title: 'private\nmarker' }, { event_id: 'private\u0000marker' },
    { event_id: 'x'.repeat(129) }, { event_id: 1.5 }, { type: 'unknown' },
    { start: '2026-12-05T10:00:00' }, { start: '2026-02-30T10:00:00+03:00' },
    { start: '2026-12-05T24:00:00+03:00' }, { start: '2026-12-05T10:60:00+03:00' },
    { start: '2026-12-05T10:00:00+24:00' }, { end: event.start }, { end: '2027-01-06T10:00:01+03:00' },
  ]) {
    const f = fixture({ fetchImpl: () => json([{ ...event, ...change }]) });
    await assert.rejects(f.read(day), code('radio_schedule_unavailable', 502));
  }
  for (const payload of [null, {}, [null], Array.from({ length: 1001 }, () => event)]) {
    await assert.rejects(fixture({ fetchImpl: () => json(payload) }).read(day), code('radio_schedule_unavailable', 502));
  }
});

test('provider redirects, HTML, oversized bodies and malformed encodings never escape as report data or diagnostics', async () => {
  const moved = json([event]);
  Object.defineProperty(moved, 'url', { value: 'https://evil.example/private' });
  for (const response of [
    () => new Response(null, { status: 302, headers: { Location: 'https://evil.example' } }),
    () => moved,
    () => new Response('<h1>private-server-debug</h1>', { headers: { 'Content-Type': 'text/html' } }),
    () => json([], 200, { 'Content-Length': '524289' }),
    () => new Response(' '.repeat(524289), { headers: { 'Content-Type': 'application/json' } }),
    () => new Response(new Uint8Array([0xff]), { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    const f = fixture({ fetchImpl: response });
    await assert.rejects(f.read(day), code('radio_schedule_unavailable', 502));
    assert.deepEqual(f.logs.map(value => JSON.parse(value)), [{ event: 'cms_radio_schedule_failed', code: 'radio_schedule_unavailable' }]);
  }
});

test('the six-second deadline aborts an unresponsive fetch with a fixed timeout error', async () => {
  let delay;
  const cleared = [];
  const f = fixture({ fetchImpl: () => new Promise(() => {}), setTimer(callback, milliseconds) { delay = milliseconds; queueMicrotask(callback); return 23; }, clearTimer: id => cleared.push(id) });
  await assert.rejects(f.read(day), code('radio_schedule_timeout', 504));
  assert.equal(delay, 6000);
  assert.equal(f.calls[0].options.signal.aborted, true);
  assert.deepEqual(cleared, [23]);
});

test('the same deadline covers stalled response bodies and releases the response reader', async () => {
  let expire;
  let cancelled = false;
  const body = new ReadableStream({ cancel() { cancelled = true; } });
  const f = fixture({ fetchImpl: () => new Response(body, { headers: { 'Content-Type': 'application/json' } }),
    setTimer(callback) { expire = callback; return 1; }, clearTimer() {} });
  const pending = f.read(day);
  await new Promise(resolve => setImmediate(resolve));
  expire();
  await assert.rejects(pending, code('radio_schedule_timeout', 504));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, true);
  assert.equal(body.locked, false);
});
