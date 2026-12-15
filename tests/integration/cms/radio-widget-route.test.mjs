import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { fetchRadioCountries } from '../../../server/cms/radio-widget.mjs';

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
    logger: { error() {} },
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

  assert.equal((await worker.fetch(new globalThis.Request('https://rayanfm.net/api/radio/countries?private=1'), {})).status, 400);
  assert.equal((await worker.fetch(new globalThis.Request('https://rayanfm.net/api/radio/countries', { method: 'POST' }), {})).status, 405);
});
