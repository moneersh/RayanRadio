import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createRadioAudience } from '../../../server/cms/radio-audience.mjs';

const migration = readFileSync(new globalThis.URL('../../../deployment/cms/migrations/0023_radio_audience.sql', import.meta.url), 'utf8');
const start = Date.parse('2026-12-20T08:00:00Z');
const unavailable = error => error.code === 'radio_audience_unavailable' && error.status === 502;
const sample = (listeners = 3) => ({ countries: [
  { country: 'United Kingdom', countryCode: 'gb', listeners },
  { country: 'Canada', countryCode: 'ca', listeners: 4 },
] });

function fixture(options = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  const calls = [];
  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args),
    async first() {
      calls.push(sql);
      return sqlite.prepare(sql).get(...values) || null;
    },
  });
  const env = { CMS_DB: { prepare: sql => statement(sql) } };
  let clock = start;
  let input = sample();
  let requests = 0;
  let draws = 0;
  const errors = [];
  const audience = createRadioAudience({
    countries: options.countries || (async () => { requests++; return input; }),
    random: options.random || (() => { draws++; return draws % 2 ? 0 : 0.999999; }),
    now: () => clock,
    logger: { error: value => errors.push(value) },
  });
  return {
    sqlite, calls, env, audience, errors,
    clock: value => { clock = value; }, input: value => { input = value; },
    requests: () => requests, draws: () => draws,
    row: () => sqlite.prepare('SELECT * FROM cms_radio_audience WHERE id=1').get(),
  };
}

test('migration seeds a separate estimate singleton without changing raw measurements', () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec('CREATE TABLE cms_radio_listener_history(current_listeners INTEGER); INSERT INTO cms_radio_listener_history VALUES(3)');
    sqlite.exec(migration);
    assert.deepEqual({ ...sqlite.prepare('SELECT * FROM cms_radio_audience').get() }, {
      id: 1, revision: 0, snapshot_json: null, updated_at: null,
    });
    assert.equal(sqlite.prepare('SELECT current_listeners FROM cms_radio_listener_history').get().current_listeners, 3);
    assert.throws(() => sqlite.prepare('INSERT INTO cms_radio_audience(id) VALUES(2)').run());
    assert.throws(() => sqlite.prepare("UPDATE cms_radio_audience SET snapshot_json='not-json'").run());
  } finally { sqlite.close(); }
});

test('draws inclusive multipliers from two to six, sums each country once and publishes no raw state', async () => {
  const f = fixture();
  try {
    const input = sample();
    f.input(input);
    const result = await f.audience.read(f.env);
    assert.deepEqual(result, {
      countries: [
        { country: 'United Kingdom', countryCode: 'gb', listeners: 6 },
        { country: 'Canada', countryCode: 'ca', listeners: 24 },
      ],
      totalListeners: 30, updatedAt: new Date(start).toISOString(), stale: false,
    });
    assert.equal(f.draws(), 2);
    assert.equal(JSON.stringify(result).includes('multiplier'), false);
    assert.equal(JSON.stringify(result).includes('rawListeners'), false);
    assert.deepEqual(input, sample(), 'Source measurements are never modified');
    const stored = JSON.parse(f.row().snapshot_json);
    assert.deepEqual(stored.countries.map(row => [row.rawListeners, row.multiplier]), [[3, 2], [4, 6]]);
    assert.equal(stored.totalListeners, result.totalListeners);
  } finally { f.sqlite.close(); }
});

test('keeps factors on unchanged raw counts and code-stable renames, redraws changed countries and removes absent rows', async () => {
  const f = fixture();
  try {
    await f.audience.read(f.env);
    f.input({ countries: [
      { country: 'Canada renamed', countryCode: 'CA', listeners: 4 },
      { country: 'United Kingdom', countryCode: 'gb', listeners: 5 },
    ] });
    f.clock(start + 30000);
    const changed = await f.audience.read(f.env);
    assert.deepEqual(changed.countries.map(row => row.listeners), [24, 10]);
    assert.equal(changed.totalListeners, 34);
    assert.equal(f.draws(), 3, 'Only the changed raw count draws again');
    f.input({ countries: [] });
    f.clock(start + 60000);
    assert.deepEqual((await f.audience.read(f.env)).countries, []);
    assert.equal((await f.audience.read(f.env)).totalListeners, 0);
    f.input(sample());
    f.clock(start + 90000);
    assert.equal((await f.audience.read(f.env)).totalListeners, 26);
    assert.equal(f.draws(), 5, 'A returning country draws a new factor');
  } finally { f.sqlite.close(); }
});

test('persists factors across factory restarts, unchanged refreshes and name-only feeds', async () => {
  const f = fixture();
  try {
    f.input({ countries: [{ country: ' New Zealand ', listeners: 9 }] });
    const first = await f.audience.read(f.env);
    let requests = 0;
    const reloaded = createRadioAudience({
      countries: async () => { requests++; return { countries: [{ country: 'NEW   ZEALAND', listeners: 9 }] }; },
      random: () => { throw new Error('An unchanged country must not draw again'); }, now: () => start + 30000,
    });
    const result = await reloaded.read(f.env);
    assert.equal(requests, 1);
    assert.equal(result.totalListeners, first.totalListeners);
    assert.equal(result.countries[0].listeners, 18);
    assert.equal(f.row().revision, 2);
    const fresh = createRadioAudience({
      countries: async () => { throw new Error('Persisted fresh snapshot must skip upstream'); }, now: () => start + 30001,
    });
    assert.deepEqual(await fresh.read(f.env), result);
  } finally { f.sqlite.close(); }
});

test('concurrent isolates publish the persisted winning factors instead of their own losing random draws', async () => {
  const f = fixture();
  try {
    const first = createRadioAudience({ countries: async () => sample(), random: () => 0, now: () => start });
    const second = createRadioAudience({ countries: async () => sample(), random: () => 0.99, now: () => start });
    const [one, two] = await Promise.all([first.read(f.env), second.read(f.env)]);
    assert.deepEqual(one, two);
    assert.equal(one.totalListeners, 14);
    assert.equal(f.row().revision, 1);
  } finally { f.sqlite.close(); }
});

test('coalesces callers per database binding, owns the pending context and isolates returned objects', async () => {
  let finish;
  let requests = 0;
  const f = fixture({ countries: () => { requests++; return new Promise(resolve => { finish = resolve; }); } });
  try {
    const retained = [];
    const context = { waitUntil: promise => retained.push(promise) };
    const one = f.audience.read(f.env, context);
    const two = f.audience.read(f.env, context);
    await new Promise(resolve => globalThis.setImmediate(resolve));
    assert.equal(requests, 1);
    assert.equal(retained.length, 1);
    finish(sample());
    const [first, second] = await Promise.all([one, two]);
    first.countries[0].listeners = 999;
    assert.equal(second.countries[0].listeners, 6);
    assert.equal((await f.audience.read(f.env)).countries[0].listeners, 6);
    await Promise.all(retained);
    const separate = fixture();
    try {
      const other = f.audience.read(separate.env);
      await new Promise(resolve => globalThis.setImmediate(resolve));
      finish({ countries: [{ country: 'Elsewhere', listeners: 1 }] });
      assert.equal((await other).totalListeners, 2);
      assert.equal(requests, 2);
    } finally { separate.sqlite.close(); }
  } finally { f.sqlite.close(); }
});

test('provider failures retain original stale time briefly, bound retries and expire without inventing zero', async () => {
  let failed = false;
  let requests = 0;
  const f = fixture({ countries: async () => { requests++; if (failed) throw new Error('private provider detail'); return sample(); } });
  try {
    const initial = await f.audience.read(f.env);
    f.clock(start + 29999);
    assert.deepEqual(await f.audience.read(f.env), initial);
    assert.equal(requests, 1);
    failed = true;
    f.clock(start + 30000);
    assert.deepEqual(await f.audience.read(f.env), { ...initial, stale: true });
    assert.deepEqual(await f.audience.read(f.env), { ...initial, stale: true });
    assert.equal(requests, 2);
    f.clock(start + 119999);
    assert.equal((await f.audience.read(f.env)).stale, true);
    f.clock(start + 120000);
    await assert.rejects(f.audience.read(f.env), unavailable);
    assert.equal(JSON.stringify(f.errors).includes('private provider detail'), false);
  } finally { f.sqlite.close(); }
});

test('storage failures preserve a bounded earlier observation and missing migration fails unavailable', async () => {
  const f = fixture();
  try {
    const initial = await f.audience.read(f.env);
    f.sqlite.exec('DROP TABLE cms_radio_audience');
    f.clock(start + 30000);
    assert.deepEqual(await f.audience.read(f.env), { ...initial, stale: true });
    f.clock(start + 120000);
    await assert.rejects(f.audience.read(f.env), unavailable);
    const cold = createRadioAudience({ countries: async () => sample(), logger: { error() {} } });
    await assert.rejects(cold.read(f.env), unavailable);
    for (const env of [undefined, {}, { CMS_DB: {} }]) await assert.rejects(cold.read(env), unavailable);
  } finally { f.sqlite.close(); }
});

test('rejects ambiguous or oversized country snapshots and invalid raw counts or random draws', async () => {
  const invalid = [null, {}, { countries: Array.from({ length: 251 }, (_row, i) => ({ country: `C${i}`, listeners: 1 })) },
    { countries: Array.from({ length: 250 }, (_row, i) => ({ country: `${'\ud800'.repeat(117)}${i}`, listeners: 1 })) },
    { countries: [{ country: 'UK', countryCode: 'gb', listeners: 1 }, { country: 'Other UK label', countryCode: 'GB', listeners: 2 }] },
    { countries: [{ country: ' New Zealand ', listeners: 1 }, { country: 'new   zealand', listeners: 2 }] },
    { countries: [{ country: 'Country', listeners: -1 }] }, { countries: [{ country: 'Country', listeners: 1.5 }] },
    { countries: [{ country: 'Country', listeners: '1' }] }, { countries: [{ country: 'Country', countryCode: 'bad', listeners: 1 }] }];
  for (const input of invalid) {
    const f = fixture();
    try {
      f.input(input);
      await assert.rejects(f.audience.read(f.env), unavailable);
      assert.equal(f.row().revision, 0);
    } finally { f.sqlite.close(); }
  }
  for (const draw of [-1, 1, NaN, Infinity, '0.5']) {
    const f = fixture({ random: () => draw });
    try { await assert.rejects(f.audience.read(f.env), unavailable); }
    finally { f.sqlite.close(); }
  }
});

test('supports all 250 country rows, safe large totals and unchanged real zero', async () => {
  const f = fixture({ random: () => 0.99 });
  try {
    f.input({ countries: Array.from({ length: 250 }, (_value, i) => ({ country: `Country ${i}`, listeners: 2147483647 })) });
    const result = await f.audience.read(f.env);
    assert.equal(result.countries.length, 250);
    assert.equal(result.totalListeners, 250 * 2147483647 * 6);
    f.input({ countries: [{ country: 'Zero', listeners: 0 }] });
    f.clock(start + 30000);
    const zero = await f.audience.read(f.env);
    assert.equal(zero.totalListeners, 0);
    assert.equal(zero.countries[0].listeners, 0);
  } finally { f.sqlite.close(); }
});
