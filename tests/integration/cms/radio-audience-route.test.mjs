import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://admin.rayanfm.net';
const updatedAt = '2026-12-19T12:00:00.000Z';
const raw = { station: 'Rayan FM', online: true, currentListeners: 5, currentSong: 'Programme', updatedAt, stale: false };
const estimate = {
  countries: [{ country: 'United Kingdom', countryCode: 'gb', listeners: 4 }, { country: 'United States', countryCode: 'us', listeners: 18 }],
  totalListeners: 22, updatedAt, stale: false,
};
const metadata = { ...raw, bitrateKbps: 128, format: 'audio/aacp', sampleRateHz: 44100,
  coverArt: null, trackHistory: [], historyUpdatedAt: null, historyStale: true };

function fixture({ visible = true, stale = false, fail = false } = {}) {
  let audienceCalls = 0;
  const contexts = [];
  const worker = createCmsWorker({
    authenticate: async () => ({ email: 'rayanfm90.2@gmail.com', sub: 'manager' }),
    radioStatus: async () => ({ ...raw }), radioMetadata: async () => ({ ...metadata }),
    radioVisibility: { visible: async () => visible },
    radioAudience: { async read(_env, context) {
      audienceCalls++;
      contexts.push(context);
      if (fail) throw new CmsError('radio_audience_unavailable', 502);
      return { ...estimate, stale };
    } },
    logger: { error() {} },
  });
  const request = (path, context) => worker.fetch(new Request(origin + path), {}, context);
  return { request, contexts, calls: () => audienceCalls };
}

test('all public radio count endpoints share the adjusted country sum while admin retains raw measurements', async () => {
  const f = fixture();
  const context = { waitUntil() {} };
  const countriesResponse = await f.request('/api/radio/countries', context);
  assert.equal(countriesResponse.status, 200);
  assert.equal(countriesResponse.headers.get('Cache-Control'), 'no-store');
  const countries = await countriesResponse.json();
  assert.deepEqual(countries, estimate);
  const sum = countries.countries.reduce((total, country) => total + country.listeners, 0);
  assert.equal((await (await f.request('/api/radio/status', context)).json()).currentListeners, sum);
  assert.equal((await (await f.request('/api/radio/metadata', context)).json()).currentListeners, sum);
  assert.ok(f.contexts.every(item => item === context));
  const calls = f.calls();
  assert.equal((await (await f.request('/api/admin/analytics/radio')).json()).currentListeners, 5);
  assert.equal(f.calls(), calls, 'Private analytics must not consume the public estimate');
  assert.equal(raw.currentListeners, 5);
});

test('hidden totals do not read estimates or expose raw provider counts', async () => {
  const f = fixture({ visible: false });
  for (const path of ['/api/radio/status', '/api/radio/metadata']) {
    const data = await (await f.request(path)).json();
    assert.equal(data.currentListeners, null);
    assert.equal(data.currentSong, 'Programme');
  }
  assert.equal(f.calls(), 0);
});

test('delayed or unavailable country estimates never fall back to raw totals or disrupt playback metadata', async () => {
  for (const options of [{ stale: true }, { fail: true }]) {
    const f = fixture(options);
    for (const path of ['/api/radio/status', '/api/radio/metadata']) {
      const response = await f.request(path);
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.currentListeners, null);
      assert.equal(data.currentSong, 'Programme');
      assert.equal(data.online, true);
    }
    const countries = await f.request('/api/radio/countries');
    if (options.fail) {
      assert.equal(countries.status, 502);
      assert.deepEqual(await countries.json(), { error: 'radio_audience_unavailable' });
    } else assert.equal((await countries.json()).stale, true);
  }
});
