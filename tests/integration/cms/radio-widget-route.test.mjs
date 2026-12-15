import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { fetchRadioCountries, fetchRadioSchedule } from '../../../server/cms/radio-widget.mjs';

const countryHtml = '<html><body><table><tr><td><img alt="United Kingdom"></td><td>United Kingdom</td><td>17</td></tr><tr><td><img alt="United States"></td><td>United States</td><td>12</td></tr></table></body></html>';

test('country statistics proxy parses public HTML into a bounded native payload', async () => {
  const result = await fetchRadioCountries(async () => new globalThis.Response(countryHtml, {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  }));
  assert.deepEqual(result, {
    countries: [
      { country: 'United Kingdom', listeners: 17 },
      { country: 'United States', listeners: 12 },
    ],
  });
});

test('country statistics route returns public JSON and rejects unsupported requests', async () => {
  const worker = createCmsWorker({
    radioCountries: async () => ({ countries: [{ country: 'United Kingdom', listeners: 17 }] }),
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
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=60, stale-while-revalidate=300');
  assert.deepEqual(await response.json(), { countries: [{ country: 'United Kingdom', listeners: 17 }] });

  const schedule = await worker.fetch(new globalThis.Request('https://rayanfm.net/api/radio/schedule?start=2026-12-15&end=2026-12-16', {
    headers: { Origin: 'https://rayanfm.net' },
  }), {});
  assert.equal(schedule.status, 200);
  assert.equal((await schedule.json())[0].title, 'Morning');

  assert.equal((await worker.fetch(new globalThis.Request('https://rayanfm.net/api/radio/countries?private=1'), {})).status, 400);
  assert.equal((await worker.fetch(new globalThis.Request('https://rayanfm.net/api/radio/countries', { method: 'POST' }), {})).status, 405);
});
