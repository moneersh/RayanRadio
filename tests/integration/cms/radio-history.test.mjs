import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { URL, URLSearchParams } from 'node:url';
import { createRadioHistory, parseRadioHistoryQuery } from '../../../server/cms/radio-history.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const migration = readFileSync(new URL('../../../deployment/cms/migrations/0012_radio_listener_history.sql', import.meta.url), 'utf8');
const clock = Date.parse('2026-12-04T12:45:00Z');
const quarter = 900_000, day = 86_400_000;
const code = (expected, status = 503) => error => error.code === expected && error.status === status;

export function historyFixture({ providerFailure } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  let at = clock, providerCalls = 0;
  const calls = [];
  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args),
    async run() { calls.push(sql); return { meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }; },
    async all() { calls.push(sql); return { results: sqlite.prepare(sql).all(...values) }; },
  });
  const env = { CMS_DB: { prepare: sql => statement(sql) } };
  const snapshot = (overrides = {}) => ({ station: 'Rayan FM', stale: false, updatedAt: new Date(at).toISOString(), currentListeners: 23, peakListeners: 80, ...overrides });
  const history = createRadioHistory({ now: () => at, radioStatus: async () => {
    providerCalls++;
    if (providerFailure) throw providerFailure;
    return snapshot();
  } });
  const seed = (observedAt, current, peak) => sqlite.prepare(`INSERT INTO cms_radio_listener_history
    (sampled_at,observed_at,current_listeners,peak_listeners) VALUES(?,?,?,?)`).run(Math.floor(observedAt / quarter) * quarter, observedAt, current, peak);
  return { sqlite, env, calls, snapshot, history, seed, setTime: value => { at = value; }, now: () => at,
    providerCalls: () => providerCalls, rows: () => sqlite.prepare('SELECT * FROM cms_radio_listener_history ORDER BY sampled_at').all(), close: () => sqlite.close() };
}

test('history migration stores only bounded raw aggregate counters and timestamps while preserving unrelated records', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec("CREATE TABLE unrelated(value TEXT); INSERT INTO unrelated VALUES('preserved');"); db.exec(migration);
    const insert = db.prepare('INSERT INTO cms_radio_listener_history VALUES(?,?,?,?)');
    insert.run(clock, clock, 0, 2_147_483_647);
    assert.equal(db.prepare('SELECT value FROM unrelated').get().value, 'preserved');
    for (const values of [[clock + 1, clock + 1, 1, 2], [clock + quarter, clock, 1, 2], [clock + quarter, clock + quarter, -1, 2],
      [clock + quarter, clock + quarter, 1.5, 2], [clock + quarter, clock + quarter, 1, 2_147_483_648], [clock + quarter, clock + quarter, null, null]]) assert.throws(() => insert.run(...values));
    assert.deepEqual(db.prepare('PRAGMA table_info(cms_radio_listener_history)').all().map(row => row.name), ['sampled_at', 'observed_at', 'current_listeners', 'peak_listeners']);
  } finally { db.close(); }
});

test('raw observations persist across factories, deduplicate by provider quarter-hour, and preserve genuine zeros', async () => {
  const f = historyFixture();
  try {
    assert.deepEqual(await f.history.record(f.env, f.snapshot()), { stored: true });
    f.setTime(clock + 60_000);
    assert.deepEqual(await f.history.record(f.env, f.snapshot({ currentListeners: 99, peakListeners: 100 })), { stored: false });
    assert.equal(f.rows().length, 1); assert.equal(f.rows()[0].current_listeners, 23); assert.equal(f.rows()[0].peak_listeners, 80);
    const reloaded = createRadioHistory({ now: f.now });
    const report = await reloaded.read(f.env, { days: 1 });
    assert.equal(report.sampleCount, 1);
    assert.deepEqual(report.points.at(-1), { at: new Date(clock).toISOString(), currentListeners: 23, peakListeners: 80, sampleCount: 1 });
    f.setTime(clock + quarter);
    await f.history.record(f.env, f.snapshot({ currentListeners: 0, peakListeners: 0 }));
    assert.deepEqual((await reloaded.read(f.env, { days: 1 })).points.at(-1), { at: new Date(clock + quarter).toISOString(), currentListeners: 0, peakListeners: 0, sampleCount: 1 });
  } finally { f.close(); }
});

test('cached provider timestamps stay in their actual bucket and stale, absent, future or invalid observations never become new samples', async () => {
  const f = historyFixture();
  try {
    await f.history.record(f.env, f.snapshot());
    f.setTime(clock + quarter + 10_000);
    const justBeforeBoundary = clock + quarter - 5_000;
    await f.history.record(f.env, f.snapshot({ updatedAt: new Date(justBeforeBoundary).toISOString() }));
    assert.equal(f.rows().length, 1, 'A cached observation cannot manufacture a sample in the next quarter-hour');
    for (const sample of [null, f.snapshot({ stale: true }), f.snapshot({ updatedAt: 'invalid' }),
      f.snapshot({ updatedAt: new Date(f.now() + 1).toISOString() }), f.snapshot({ updatedAt: new Date(f.now() - 120_000).toISOString() }),
      f.snapshot({ currentListeners: null, peakListeners: null })]) assert.deepEqual(await f.history.record(f.env, sample), { stored: false });
    for (const sample of [f.snapshot({ currentListeners: -1 }), f.snapshot({ currentListeners: '7' }), f.snapshot({ peakListeners: 2_147_483_648 }), f.snapshot({ currentListeners: undefined })]) {
      await assert.rejects(f.history.record(f.env, sample), code('radio_history_invalid_snapshot', 502));
    }
    assert.equal(f.rows().length, 1); assert.equal(f.rows()[0].current_listeners, 23);
  } finally { f.close(); }
});

test('collection prunes only expired history during provider outages and keeps recent observations intact', async () => {
  const f = historyFixture({ providerFailure: new CmsError('radio_unavailable', 502) });
  try {
    f.seed(clock - 90 * day - quarter, 1, 2); f.seed(clock - 90 * day, 3, 4); f.seed(clock - quarter, 5, 8);
    await assert.rejects(f.history.collect(f.env), code('radio_unavailable', 502));
    assert.equal(f.providerCalls(), 1);
    assert.equal(f.rows().length, 1); assert.equal(f.rows()[0].current_listeners, 5);
    const report = await f.history.read(f.env, { days: 90 });
    assert.equal(report.sampleCount, 1); assert.equal(report.points.length, 2161);
    assert.deepEqual(report.points.at(-1), { at: '2026-12-04T12:00:00.000Z', currentListeners: 5, peakListeners: 8, sampleCount: 1 });
    assert.ok(report.points.slice(0, -1).every(point => point.currentListeners === null && point.peakListeners === null && point.sampleCount === 0));
  } finally { f.close(); }
});

test('long ranges use hourly raw averages and peak maxima while outages remain null gaps and partial counters stay available', async () => {
  const f = historyFixture();
  try {
    const hour = clock - 45 * 60_000;
    f.seed(hour, 1, 5); f.seed(hour + quarter, 2, 8); f.seed(hour + 2 * quarter, null, 7); f.seed(hour + 3 * quarter, 4, null);
    const report = await f.history.read(f.env, { days: 30 });
    assert.equal(report.source, 'shoutcast'); assert.equal(report.retentionDays, 90); assert.equal(report.intervalMinutes, 15);
    assert.equal(report.bucketMinutes, 60); assert.equal(report.points.length, 721); assert.equal(report.sampleCount, 4);
    assert.deepEqual(report.points.at(-1), { at: new Date(hour).toISOString(), currentListeners: 2, peakListeners: 8, sampleCount: 4 });
    assert.deepEqual(report.points.at(-2), { at: new Date(hour - 3_600_000).toISOString(), currentListeners: null, peakListeners: null, sampleCount: 0 });
    const short = await f.history.read(f.env, { days: 1 });
    assert.equal(short.bucketMinutes, 15); assert.equal(short.points.length, 97);
    assert.equal(short.points.at(-2).currentListeners, null); assert.equal(short.points.at(-2).peakListeners, 7);
    assert.equal(short.points.at(-1).currentListeners, 4); assert.equal(short.points.at(-1).peakListeners, null);
  } finally { f.close(); }
});

test('retention is enforced at read time even before cleanup and all history reads and queries are bounded', async () => {
  const f = historyFixture();
  try {
    f.seed(clock - 90 * day, 100, 200); f.seed(clock - 90 * day + quarter, 3, 4);
    const report = await f.history.read(f.env, { days: 90 });
    assert.equal(report.sampleCount, 1); assert.equal(report.points.length, 2161); assert.equal(f.rows().length, 2, 'History GET itself remains read-only');
    assert.equal(f.calls.some(sql => /DELETE|INSERT/.test(sql)), false);
    for (const days of [0, -1, 2, 91, 90000, '90', NaN]) await assert.rejects(f.history.read(f.env, { days }), code('invalid_query', 400));
    assert.deepEqual(parseRadioHistoryQuery(new URLSearchParams()), { days: 7 });
    for (const days of [1, 7, 30, 90]) assert.deepEqual(parseRadioHistoryQuery(new URLSearchParams({ days: String(days) })), { days });
    for (const query of ['days=0', 'days=090', 'days=90&days=1', 'days=1&url=https://evil.example', 'days=', 'refresh=1']) assert.throws(() => parseRadioHistoryQuery(new URLSearchParams(query)), code('invalid_query', 400));
  } finally { f.close(); }
});

test('database failures stay explicit and sanitized without replacing saved history with zero values', async () => {
  const history = createRadioHistory({ now: () => clock });
  await assert.rejects(history.read({}, { days: 1 }), code('cms_storage_not_configured'));
  const env = { CMS_DB: { prepare() { throw new Error('private-database-detail'); } } };
  for (const action of [() => history.read(env), () => history.record(env, { station: 'Rayan FM', stale: false, updatedAt: new Date(clock).toISOString(), currentListeners: 1, peakListeners: 2 }), () => history.prune(env)]) {
    await assert.rejects(action(), error => code('radio_history_unavailable')(error) && !error.message.includes('private'));
  }
});
