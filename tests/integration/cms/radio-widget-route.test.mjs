import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { fetchRadioCountries, fetchRadioSchedule } from '../../../server/cms/radio-widget.mjs';

const countryHtml = '<html><body><table><tr><td><img src="/system/misc/geoip/images/gb.png" alt="United Kingdom"></td><td>United Kingdom</td><td>17</td></tr><tr><td><img alt="United States" src="https://broadcast.shoutstream.co.uk:2020/system/misc/geoip/images/us.png"></td><td>United States</td><td>12</td></tr></table></body></html>';

test('country statistics proxy parses public HTML into a bounded native payload', async () => {
  const result = await fetchRadioCountries(async () => new globalThis.Response(countryHtml, {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  }));
  assert.deepEqual(result, {
    countries: [
      { country: 'United Kingdom', listeners: 17, countryCode: 'gb' },
      { country: 'United States', listeners: 12, countryCode: 'us' },
    ],
  });
});

test('country statistics keep raw rows when flag images are missing or outside the pinned provider path', async () => {
  for (const source of [
    '',
    'https://other.example/system/misc/geoip/images/ca.png',
    'http://broadcast.shoutstream.co.uk:2020/system/misc/geoip/images/ca.png',
    'https://user:password@broadcast.shoutstream.co.uk:2020/system/misc/geoip/images/ca.png',
    '/system/misc/geoip/images/ca.png?override=true',
    '/system/misc/geoip/images/ca.png#override',
    '/other/ca.png',
    '/system/misc/geoip/images/ca.svg',
    '/system/misc/geoip/images/can.png',
    'javascript:alert(1)',
  ]) {
    const html = `<table><tr><td><img alt="Canada" ${source ? `src="${source}"` : ''}></td><td>Canada</td><td>3</td></tr></table>`;
    const result = await fetchRadioCountries(async () => new globalThis.Response(html, {
      status: 200, headers: { 'Content-Type': 'text/html' },
    }));
    assert.deepEqual(result, { countries: [{ country: 'Canada', listeners: 3 }] });
  }
});

test('country statistics retain countries beyond the former top ten for a complete estimated total', async () => {
  const rows = Array.from({ length: 11 }, (_, index) => `<tr><td><img alt="Country ${index}"></td><td>Country ${index}</td><td>${index + 1}</td></tr>`).join('');
  const result = await fetchRadioCountries(async () => new globalThis.Response(`<table>${rows}</table>`, {
    status: 200, headers: { 'Content-Type': 'text/html' },
  }));
  assert.equal(result.countries.length, 11);
  assert.equal(result.countries.at(-1).listeners, 11);
  await assert.rejects(fetchRadioCountries(async () => new globalThis.Response(`<table>${rows.repeat(23)}</table>`, {
    status: 200, headers: { 'Content-Type': 'text/html' },
  })), error => error.code === 'radio_countries_unavailable');
});

test('public schedule proxy sends full Damascus midnight boundaries to the provider', async () => {
  const events = [{ id: 1, title: 'Morning', start: '2026-12-22T06:00:00+03:00', end: '2026-12-22T10:00:00+03:00' }];
  const calls = [];
  const result = await fetchRadioSchedule('2026-12-22', '2026-12-23', async (input, options) => {
    calls.push({ url: new globalThis.URL(input), options });
    return new globalThis.Response(JSON.stringify(events), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  assert.deepEqual(result, events);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.origin, 'https://broadcast.shoutstream.co.uk');
  assert.equal(calls[0].url.pathname, '/controller/Event/332/upcomingEvents');
  assert.deepEqual([...calls[0].url.searchParams], [
    ['start', '2026-12-22T00:00:00+03:00'],
    ['end', '2026-12-23T00:00:00+03:00'],
  ]);
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.credentials, 'omit');
  assert.equal(calls[0].options.redirect, 'manual');
});

test('public schedule proxy rejects invalid calendar dates and reversed ranges before fetching', async () => {
  let fetched = false;
  const fetchImpl = async () => {
    fetched = true;
    return new globalThis.Response('[]', { status: 200 });
  };
  for (const [start, end] of [
    ['2026-02-29', '2026-03-01'],
    ['2026-04-30', '2026-04-31'],
    ['2026-12-22', '2026-12-32'],
    ['2026-12-22T00:00:00Z', '2026-12-23'],
    ['2026-12-23', '2026-12-22'],
    ['2026-12-22', '2026-12-22'],
  ]) {
    await assert.rejects(fetchRadioSchedule(start, end, fetchImpl), error =>
      error.code === 'radio_schedule_invalid_date' && error.status === 400,
    );
  }
  assert.equal(fetched, false);
});

test('country statistics route returns public JSON and rejects unsupported requests', async () => {
  const worker = createCmsWorker({
    radioAudience: { read: async () => ({ countries: [{ country: 'United Kingdom', listeners: 34 }], totalListeners: 34,
      updatedAt: '2026-12-19T12:00:00.000Z', stale: false }) },
    radioScheduleData: async (start, end) => [{ id: 1, title: 'Morning', start: `${start}T06:00:00+03:00`, end: `${end}T10:00:00+03:00` }],
    logger: { error() {} },
  });

  test('schedule proxy returns one-day JSON and rejects invalid ranges', async () => {
    const result = await fetchRadioSchedule('2026-12-15', '2026-12-16', async () => new globalThis.Response(JSON.stringify([
      { id: 1, title: 'Morning', start: '2026-12-15T06:00:00+03:00', end: '2026-12-15T10:00:00+03:00' },
    ]), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    assert.equal(result[0].title, 'Morning');
    await assert.rejects(() => fetchRadioSchedule('2026-12-16', '2026-12-16'), /radio_schedule_invalid_date/);
  });

  test('CMS route configuration exposes the native country statistics API', () => {
    const configPath = new globalThis.URL('../../../deployment/cms/wrangler.jsonc', import.meta.url);
    const config = ts.parseConfigFileTextToJson(configPath.pathname, readFileSync(configPath, 'utf8')).config;
    assert.ok(config.routes.some(route => route.pattern === 'rayanfm.net/api/radio*'));
    assert.ok(config.routes.some(route => route.pattern === 'www.rayanfm.net/api/radio*'));
  });
  const response = await worker.fetch(new globalThis.Request('https://rayanfm.net/api/radio/countries', {
    headers: { Origin: 'https://rayanfm.net' },
  }), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://rayanfm.net');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { countries: [{ country: 'United Kingdom', listeners: 34 }], totalListeners: 34,
    updatedAt: '2026-12-19T12:00:00.000Z', stale: false });

  const schedule = await worker.fetch(new globalThis.Request('https://rayanfm.net/api/radio/schedule?start=2026-12-15&end=2026-12-16', {
    headers: { Origin: 'https://rayanfm.net' },
  }), {});
  assert.equal(schedule.status, 200);
  assert.equal((await schedule.json())[0].title, 'Morning');

  assert.equal((await worker.fetch(new globalThis.Request('https://rayanfm.net/api/radio/countries?private=1'), {})).status, 400);
  assert.equal((await worker.fetch(new globalThis.Request('https://rayanfm.net/api/radio/countries', { method: 'POST' }), {})).status, 405);
});
