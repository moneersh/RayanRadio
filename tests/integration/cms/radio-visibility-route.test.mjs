import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { csrfToken } from '../../../server/cms/auth.mjs';

const origin = 'https://admin.rayanfm.net';
const endpoint = '/api/admin/analytics/radio/visibility';
const identity = { email: 'rayanfm90.2@gmail.com', sub: 'manager', token: 'test-session' };
const snapshot = {
  station: 'Rayan FM', online: true, currentListeners: 17, currentSong: 'Current broadcast',
  updatedAt: '2026-12-02T12:00:00.000Z', stale: false, peakListeners: 80,
};
const migration = readFileSync(new URL('../../../deployment/cms/migrations/0010_radio_visibility.sql', import.meta.url), 'utf8');

async function fixture(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(migration);
  let signedIn = true;
  let rateLimited = false;
  let rates = 0;
  const env = {
    CMS_CSRF_SECRET: 'visibility-route-test-secret-at-least-32-characters',
    CMS_DB: { prepare: sql => ({
      first: async () => sqlite.prepare(sql).get(),
      bind: (...values) => ({ first: async () => sqlite.prepare(sql).get(...values) }),
    }) },
  };
  const worker = createCmsWorker({
    authenticate: async () => { if (!signedIn) throw new CmsError('sign_in_required', 401); return identity; },
    radioStatus: async () => snapshot,
    radioAudience: { read: async () => ({ totalListeners: 42, stale: false }) },
    storeFactory: () => ({ async consumeWriteRate(actor) {
      assert.equal(actor, identity.email);
      rates++;
      if (rateLimited) throw new CmsError('cms_write_rate_limited', 429);
    } }),
    logger: { error() {} },
  });
  const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': await csrfToken(identity, env) };
  return {
    headers,
    worker,
    env,
    setSignedIn: value => { signedIn = value; },
    setRateLimited: value => { rateLimited = value; },
    rates: () => rates,
    request: (path = endpoint, options = {}) => worker.fetch(new Request(origin + path, options), env),
    save: input => worker.fetch(new Request(origin + endpoint, { method: 'PUT', headers, body: JSON.stringify(input) }), env),
  };
}

test('admin visibility persists while public counts change immediately without altering the shared admin snapshot', async t => {
  const context = await fixture(t);
  const initial = await context.request();
  assert.equal(initial.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(initial.headers.get('Access-Control-Allow-Origin'), null);
  assert.deepEqual(await initial.json(), { listenersVisible: false, revision: 1, updatedAt: null });
  const publicCount = async () => (await (await context.request('/api/radio/status')).json()).currentListeners;
  const adminCount = async () => (await (await context.request('/api/admin/analytics/radio')).json()).currentListeners;
  assert.equal(await publicCount(), null);
  assert.equal(await adminCount(), 17);
  const shown = await context.save({ listenersVisible: true, revision: 1 });
  assert.equal(shown.status, 200);
  assert.equal((await shown.json()).revision, 2);
  assert.equal(await publicCount(), 42);
  assert.equal(await adminCount(), 17);
  const hidden = await context.save({ listenersVisible: false, revision: 2 });
  assert.equal(hidden.status, 200);
  assert.equal(await publicCount(), null);
  assert.equal(await adminCount(), 17);
  assert.equal(snapshot.currentListeners, 17);
  assert.equal(context.rates(), 2);
  const stale = await context.save({ listenersVisible: true, revision: 1 });
  assert.equal(stale.status, 409);
  assert.equal(await publicCount(), null);
});

test('visibility routes require Access, same-origin CSRF, valid inputs and existing write limits', async t => {
  const context = await fixture(t);
  context.setSignedIn(false);
  assert.equal((await context.request()).status, 401);
  assert.equal((await context.save({ listenersVisible: true, revision: 1 })).status, 401);
  context.setSignedIn(true);
  for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await context.request(endpoint, { headers })).status, 403);
  }
  for (const method of ['POST', 'DELETE', 'HEAD', 'OPTIONS']) assert.equal((await context.request(endpoint, { method })).status, 405);
  assert.equal((await context.request(endpoint + '?listenersVisible=true')).status, 400);
  assert.equal((await context.request(endpoint, { method: 'PUT', headers: { Origin: origin } })).status, 403);
  assert.equal((await context.request(endpoint, { method: 'PUT', headers: { ...context.headers, 'Content-Type': 'text/plain' }, body: '{}' })).status, 415);
  assert.equal((await context.request(endpoint, { method: 'PUT', headers: context.headers, body: 'x'.repeat(1025) })).status, 413);
  for (const input of [null, [], {}, { listenersVisible: 'true', revision: 1 }, { listenersVisible: true },
    { listenersVisible: false, revision: 0 }, { listenersVisible: true, revision: 1, extra: true }]) {
    assert.equal((await context.save(input)).status, 400);
  }
  assert.equal(context.rates(), 0);
  context.setRateLimited(true);
  assert.equal((await context.save({ listenersVisible: true, revision: 1 })).status, 429);
  assert.deepEqual(await (await context.request()).json(), { listenersVisible: false, revision: 1, updatedAt: null });
});

test('public status fails closed for visibility storage failures without disrupting playback metadata or admin metrics', async () => {
  const worker = createCmsWorker({
    authenticate: async () => identity,
    radioStatus: async () => snapshot,
    logger: { error() {} },
  });
  for (const env of [{}, { CMS_DB: { prepare() { throw new Error('unavailable'); } } }]) {
    const response = await worker.fetch(new Request(origin + '/api/radio/status'), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      station: snapshot.station, online: true, currentListeners: null, currentSong: snapshot.currentSong,
      activeSource: null, updatedAt: snapshot.updatedAt, stale: false,
    });
    const admin = await worker.fetch(new Request(origin + '/api/admin/analytics/radio'), env);
    assert.equal(admin.status, 200);
    assert.equal((await admin.json()).currentListeners, 17);
  }
});
