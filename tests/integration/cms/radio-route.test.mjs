import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://admin.rayanfm.net';
const publicPath = '/api/radio/status';
const privatePath = '/api/admin/analytics/radio';
const snapshot = {
  station: 'Rayan FM', online: true, currentListeners: 0, currentSong: null,
  reportedStation: 'Old station label', uniqueListeners: 0, peakListeners: 12,
  maxListeners: 1000, directoryListed: true, bitrateKbps: 128, uptimeSeconds: 400,
  updatedAt: '2026-11-22T12:00:00.000Z', stale: false,
};

function setup({ failure, signedIn = true, listenersVisible = false, activeSource = null } = {}) {
  const calls = { authenticate: 0, radio: 0, source: 0 };
  const contexts = [];
  const worker = createCmsWorker({
    authenticate: async () => {
      calls.authenticate++;
      if (!signedIn) throw new CmsError('sign_in_required', 401);
      return { email: 'rayanfm90.2@gmail.com', sub: 'test-manager' };
    },
    storeFactory: () => { throw new Error('Radio must not access the staff database'); },
    radioVisibility: { visible: async () => listenersVisible },
    radioAudience: { read: async () => ({ totalListeners: 0, stale: false }) },
    radioStatus: async context => {
      calls.radio++;
      contexts.push(context);
      if (failure) throw failure;
      return { ...snapshot };
    },
    radioSourceStatus: async () => { calls.source++; return activeSource; },
    logger: { error() {} },
  });
  const request = (path = publicPath, options = {}, context) => worker.fetch(new Request(origin + path, options), {}, context);
  return { request, calls, contexts };
}

test('public radio hides listener counts by default while retaining station and playback metadata', async () => {
  const { request, calls } = setup({ signedIn: false });
  const response = await request(publicPath, { headers: { Origin: 'https://rayanfm.net' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://rayanfm.net');
  assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(response.headers.get('Vary'), 'Origin');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), {
    station: 'Rayan FM', online: true, currentListeners: null, currentSong: null,
    activeSource: null, updatedAt: snapshot.updatedAt, stale: false,
  });
  assert.equal(calls.authenticate, 0);
  assert.equal(calls.radio, 1);
  assert.equal(calls.source, 1);
});

test('public radio exposes only the normalized active source', async () => {
  for (const activeSource of ['autodj', 'live-dj']) {
    const { request } = setup({ activeSource });
    const response = await request();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).activeSource, activeSource);
  }
});

test('a saved visible setting exposes genuine zero while admin summaries always retain the full counts', async () => {
  const visible = setup({ listenersVisible: true, signedIn: false });
  assert.equal((await (await visible.request()).json()).currentListeners, 0);
  const hidden = setup();
  assert.equal((await (await hidden.request(privatePath)).json()).currentListeners, 0);
});

test('public and authenticated radio summaries forward their current HTTP execution context', async () => {
  const { request, contexts } = setup();
  const publicContext = { waitUntil() {} };
  const privateContext = { waitUntil() {} };
  assert.equal((await request(publicPath, {}, publicContext)).status, 200);
  assert.equal((await request(privatePath, {}, privateContext)).status, 200);
  assert.equal(contexts[0], publicContext);
  assert.equal(contexts[1], privateContext);
});

test('radio CORS, method and query boundaries prevent arbitrary upstream requests', async () => {
  const { request, calls } = setup();
  assert.equal((await request(publicPath, { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await request(publicPath + '?url=https://evil.example')).status, 400);
  assert.equal((await request(publicPath, { method: 'POST' })).status, 405);
  assert.equal((await request(publicPath, { method: 'OPTIONS', headers: {
    Origin: 'https://www.rayanfm.net', 'Access-Control-Request-Method': 'GET',
  } })).status, 204);
  assert.equal((await request(publicPath, { method: 'OPTIONS', headers: {
    Origin: 'https://rayanfm.net', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization',
  } })).status, 403);
  assert.equal(calls.radio, 0);
});

test('detailed radio metrics require manager authentication and remain private', async () => {
  const { request, calls } = setup();
  const response = await request(privatePath);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.deepEqual(await response.json(), snapshot);
  assert.equal(calls.authenticate, 1);
  assert.equal(calls.radio, 1);

  const anonymous = setup({ signedIn: false });
  assert.equal((await anonymous.request(privatePath)).status, 401);
  assert.equal(anonymous.calls.radio, 0);
});

test('private radio rejects cross-site requests and failures never become zero traffic', async () => {
  const { request, calls } = setup();
  for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await request(privatePath, { headers })).status, 403);
  }
  assert.equal((await request(privatePath + '?refresh=1')).status, 400);
  assert.equal((await request(privatePath, { method: 'POST' })).status, 405);
  assert.equal(calls.radio, 0);

  const unavailable = setup({ failure: new CmsError('radio_unavailable', 502) });
  const response = await unavailable.request();
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: 'radio_unavailable' });
});

test('radio runtime diagnostics exclude provider text and credentials, and absent snapshots fail closed', async () => {
  const logs = [];
  const failure = new TypeError('Cannot perform I/O on behalf of a different request: private-provider-detail');
  failure.stack = 'TypeError: private-provider-detail\n    at Object.fetch (worker.js:123:45)';
  const worker = createCmsWorker({ radioStatus: async () => { throw failure; }, logger: { error: value => logs.push(JSON.parse(value)) } });
  const response = await worker.fetch(new Request(origin + publicPath), {});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'cms_unavailable' });
  assert.deepEqual(logs[0], { event: 'cms_radio_runtime_failed', name: 'TypeError', reason: 'request_context', line: 123, column: 45 });
  assert.equal(JSON.stringify(logs).includes('private-provider-detail'), false);
  const absent = createCmsWorker({ radioStatus: async () => undefined });
  const missing = await absent.fetch(new Request(origin + publicPath), {});
  assert.equal(missing.status, 502);
  assert.deepEqual(await missing.json(), { error: 'radio_unavailable' });
});
