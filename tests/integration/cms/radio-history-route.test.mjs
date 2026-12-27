import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { createRadioHistory } from '../../../server/cms/radio-history.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://admin.rayanfm.net', path = '/api/admin/analytics/radio/history';
const clock = Date.parse('2026-12-04T12:45:00Z');
const snapshot = { station: 'Rayan FM', stale: false, online: true, updatedAt: new Date(clock).toISOString(), currentListeners: 13, peakListeners: 47, currentSong: null };
const migration = readFileSync(new URL('../../../deployment/cms/migrations/0012_radio_listener_history.sql', import.meta.url), 'utf8');

function fixture({ signedIn = true, recordFailure = false } = {}) {
  const db = new DatabaseSync(':memory:'); db.exec(migration);
  const calls = { authenticate: 0, live: 0, read: 0, record: 0 };
  const statement = (sql, values = []) => ({ bind: (...args) => statement(sql, args),
    async run() { return { meta: { changes: Number(db.prepare(sql).run(...values).changes) } }; },
    async all() { return { results: db.prepare(sql).all(...values) }; } });
  const env = { CMS_DB: { prepare: sql => statement(sql) } };
  const history = createRadioHistory({ now: () => clock });
  const worker = createCmsWorker({ authenticate: async () => { calls.authenticate++; if (!signedIn) throw new CmsError('sign_in_required', 401); return { email: 'rayanfm90.2@gmail.com', sub: 'manager' }; },
    radioStatus: async () => { calls.live++; return globalThis.structuredClone(snapshot); }, radioVisibility: { visible: async () => true },
    radioAudience: { read: async () => ({ totalListeners: 52, stale: false }) },
    radioHistory: { read: async (...args) => { calls.read++; return history.read(...args); }, record: async (...args) => { calls.record++; if (recordFailure) throw new Error('private-database-detail'); return history.record(...args); } },
    logger: { error() {} } });
  return { env, db, calls, history, request: (url = path, options = {}, context) => worker.fetch(new globalThis.Request(origin + url, options), env, context), close: () => db.close() };
}

test('manager history is private, bounded and raw, and reads do not request new provider data', async () => {
  const f = fixture();
  try {
    await f.history.record(f.env, snapshot);
    const response = await f.request(path + '?days=90');
    assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    const report = await response.json();
    assert.equal(report.retentionDays, 90); assert.equal(report.bucketMinutes, 60); assert.equal(report.points.length, 2161);
    assert.equal(report.points.at(-1).currentListeners, 13); assert.equal(report.points.at(-1).peakListeners, 47);
    assert.equal(f.calls.authenticate, 1); assert.equal(f.calls.live, 0); assert.equal(f.calls.record, 0);
  } finally { f.close(); }
});

test('history rejects anonymous, cross-site, unsupported method, alias and unbounded query requests before reading storage', async () => {
  const anonymous = fixture({ signedIn: false });
  try { assert.equal((await anonymous.request()).status, 401); assert.equal(anonymous.calls.read, 0); } finally { anonymous.close(); }
  const f = fixture();
  try {
    for (const query of ['?days=2', '?days=91', '?days=1&days=7', '?url=https://evil.example']) assert.equal((await f.request(path + query)).status, 400);
    for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) assert.equal((await f.request(path, { headers })).status, 403);
    assert.equal((await f.request(path, { method: 'POST' })).status, 405);
    for (const url of ['/api/radio/history', '/api/public/radio/history', path + '/extra']) assert.equal((await f.request(url)).status, 404);
    assert.equal(f.calls.read, 0); assert.equal(f.calls.live, 0);
  } finally { f.close(); }
});

test('public estimates never enter provider history while protected live reads record raw measurements', async () => {
  for (const recordFailure of [false, true]) {
    const f = fixture({ recordFailure });
    try {
      assert.equal((await (await f.request('/api/radio/status')).json()).currentListeners, 52); assert.equal(f.calls.record, 0);
      const response = await f.request('/api/admin/analytics/radio');
      assert.equal(response.status, 200); assert.equal((await response.json()).currentListeners, 13); assert.equal(f.calls.record, 1);
      assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM cms_radio_listener_history').get().count, recordFailure ? 0 : 1);
    } finally { f.close(); }
  }
  const worker = createCmsWorker({ authenticate: async () => ({ email: 'rayanfm90.2@gmail.com', sub: 'manager' }),
    radioStatus: async () => snapshot, radioHistory: { record() { throw new Error('Missing D1 must not attempt a write'); } } });
  assert.equal((await worker.fetch(new globalThis.Request(origin + '/api/admin/analytics/radio'), {})).status, 200);
});

test('scheduled collection runs while the dashboard is closed and remains independent of Facebook failures in either direction', async () => {
  for (const failure of ['facebook', 'history']) {
    const calls = { facebook: 0, history: 0 }, tasks = [], logs = [];
    const worker = createCmsWorker({ facebookComments: { synchronize() { calls.facebook++; if (failure === 'facebook') throw new Error('private-facebook-detail'); return Promise.resolve(); } },
      radioHistory: { async collect(env, context) { calls.history++; assert.equal(env, environment); assert.equal(context, execution); if (failure === 'history') throw new Error('private-history-detail'); } },
      logger: { error: value => logs.push(JSON.parse(value)) } });
    const environment = {}, execution = { waitUntil: promise => tasks.push(promise) };
    await worker.scheduled({}, environment, execution); await Promise.all(tasks);
    assert.deepEqual(calls, { facebook: 1, history: 1 }); assert.equal(tasks.length, 2);
    assert.deepEqual(logs, [{ event: failure === 'facebook' ? 'cms_facebook_comments_scheduled_failed' : 'cms_radio_history_scheduled_failed' }]);
    assert.equal(JSON.stringify(logs).includes('private-'), false);
  }
});

test('the scheduled worker persists an actual provider sample without an authenticated visit or an open dashboard', async () => {
  const f = fixture(), tasks = [];
  let providerCalls = 0, facebookCalls = 0;
  try {
    const history = createRadioHistory({ now: () => clock, radioStatus: async () => { providerCalls++; return snapshot; } });
    const worker = createCmsWorker({ radioHistory: history, facebookComments: { async synchronize() { facebookCalls++; } },
      authenticate() { throw new Error('Cron must not depend on a manager session'); } });
    await worker.scheduled({}, f.env, { waitUntil: task => tasks.push(task) }); await Promise.all(tasks);
    assert.equal(providerCalls, 1); assert.equal(facebookCalls, 1);
    const row = f.db.prepare('SELECT * FROM cms_radio_listener_history').get();
    assert.equal(row.observed_at, clock); assert.equal(row.current_listeners, 13); assert.equal(row.peak_listeners, 47);
    const report = await (await f.request(path + '?days=1')).json();
    assert.equal(report.sampleCount, 1); assert.equal(report.points.at(-1).currentListeners, 13);
    assert.equal(f.calls.live, 0);
  } finally { f.close(); }
});
