import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createRadioVisibility } from '../../../server/cms/radio-visibility.mjs';

const migration = readFileSync(new URL('../../../deployment/cms/migrations/0010_radio_visibility.sql', import.meta.url), 'utf8');
const actor = 'rayanfm90.2@gmail.com';
const at = Date.parse('2026-12-02T20:00:00Z');
const errorCode = (code, status) => error => error.code === code && error.status === status;

function fixture() {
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
  const visibility = createRadioVisibility({ now: () => at });
  return { sqlite, calls, env, visibility, row: () => sqlite.prepare('SELECT * FROM cms_radio_visibility WHERE id=1').get() };
}

test('migration seeds one hidden setting without changing unrelated CMS records', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec("CREATE TABLE unrelated_record(value TEXT); INSERT INTO unrelated_record VALUES('preserved');");
    sqlite.exec(migration);
    const row = sqlite.prepare('SELECT * FROM cms_radio_visibility').get();
    assert.deepEqual({ ...row }, { id: 1, listeners_visible: 0, revision: 1, updated_at: null, updated_by: 'seed:hidden' });
    assert.equal(sqlite.prepare('SELECT value FROM unrelated_record').get().value, 'preserved');
    assert.throws(() => sqlite.prepare('INSERT INTO cms_radio_visibility(id) VALUES(2)').run());
    assert.throws(() => sqlite.prepare('UPDATE cms_radio_visibility SET listeners_visible=2').run());
  } finally { sqlite.close(); }
});

test('status and public visibility read the hidden default without writing or caching it', async () => {
  const context = fixture();
  try {
    const before = { ...context.row() };
    assert.deepEqual(await context.visibility.status(context.env), { listenersVisible: false, revision: 1, updatedAt: null });
    assert.equal(await context.visibility.visible(context.env), false);
    assert.deepEqual({ ...context.row() }, before);
    assert.ok(context.calls.every(sql => /^SELECT\b/.test(sql)));
    context.sqlite.prepare('UPDATE cms_radio_visibility SET listeners_visible=1').run();
    assert.equal(await context.visibility.visible(context.env), true, 'An existing factory must observe a later database change');
  } finally { context.sqlite.close(); }
});

test('manager updates persist visibility, revision and latest actor/time across factory reloads', async () => {
  const context = fixture();
  try {
    const enabled = await context.visibility.update(context.env, { listenersVisible: true, revision: 1 }, actor);
    assert.deepEqual(enabled, { listenersVisible: true, revision: 2, updatedAt: new Date(at).toISOString() });
    assert.equal(context.row().updated_by, actor);
    assert.equal(context.row().updated_at, at);
    const reloaded = createRadioVisibility({ now: () => at + 1000 });
    assert.deepEqual(await reloaded.status(context.env), enabled);
    assert.equal(await reloaded.visible(context.env), true);
    const hidden = await reloaded.update(context.env, { listenersVisible: false, revision: 2 }, 'another-manager');
    assert.deepEqual(hidden, { listenersVisible: false, revision: 3, updatedAt: new Date(at + 1000).toISOString() });
    assert.equal(context.row().updated_by, 'another-manager');
    assert.equal(await context.visibility.visible(context.env), false);
    assert.equal(Object.hasOwn(hidden, 'updatedBy'), false);
  } finally { context.sqlite.close(); }
});

test('atomic revision checks reject stale or simultaneous writes without overwriting the winning update', async () => {
  const context = fixture();
  try {
    const results = await Promise.allSettled([
      context.visibility.update(context.env, { listenersVisible: true, revision: 1 }, actor),
      context.visibility.update(context.env, { listenersVisible: false, revision: 1 }, 'stale-manager'),
    ]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    const rejection = results.find(result => result.status === 'rejected');
    assert.ok(errorCode('revision_conflict', 409)(rejection.reason));
    const before = { ...context.row() };
    await assert.rejects(context.visibility.update(context.env, { listenersVisible: false, revision: 1 }, actor), errorCode('revision_conflict', 409));
    assert.deepEqual({ ...context.row() }, before);
    assert.equal(before.listeners_visible, 1);
    assert.equal(before.revision, 2);
    assert.equal(before.updated_by, actor);
  } finally { context.sqlite.close(); }
});

test('only an exact boolean setting and a positive integer revision can reach storage', async () => {
  const context = fixture();
  try {
    for (const input of [null, [], true, {}, { revision: 1 }, { listenersVisible: 1, revision: 1 },
      { listenersVisible: 'true', revision: 1 }, { listenersVisible: null, revision: 1 },
      { listenersVisible: true, revision: 1, updatedBy: 'spoofed' }, { listenersVisible: true, revision: 1, endpoint: 'https://evil.example' }]) {
      await assert.rejects(context.visibility.update(context.env, input, actor), errorCode('radio_visibility_invalid_settings', 400));
    }
    for (const revision of [undefined, null, 0, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1]) {
      await assert.rejects(context.visibility.update(context.env, { listenersVisible: true, revision }, actor), errorCode('revision_required', 400));
    }
    assert.equal(context.calls.length, 0);
    assert.equal(context.row().revision, 1);
  } finally { context.sqlite.close(); }
});

test('public visibility fails closed on absent storage, missing singleton, schema/read failures or malformed state', async () => {
  const visibility = createRadioVisibility();
  for (const env of [undefined, {}, { CMS_DB: {} }]) {
    assert.equal(await visibility.visible(env), false);
    await assert.rejects(visibility.status(env), errorCode('cms_storage_not_configured', 503));
  }
  const unavailable = { CMS_DB: { prepare() { throw new Error('private storage details'); } } };
  assert.equal(await visibility.visible(unavailable), false);
  await assert.rejects(visibility.status(unavailable), errorCode('cms_storage_unavailable', 503));
  const context = fixture();
  try {
    context.sqlite.prepare('DELETE FROM cms_radio_visibility').run();
    assert.equal(await context.visibility.visible(context.env), false);
    await assert.rejects(context.visibility.status(context.env), errorCode('radio_visibility_seed_required', 503));
    assert.equal(context.row(), undefined, 'Missing settings must not be initialized by a read');
    context.sqlite.exec('DROP TABLE cms_radio_visibility');
    assert.equal(await context.visibility.visible(context.env), false);
    await assert.rejects(context.visibility.status(context.env), errorCode('cms_storage_unavailable', 503));
  } finally { context.sqlite.close(); }
  for (const row of [{ listeners_visible: 2, revision: 1, updated_at: null }, { listeners_visible: 1, revision: 0, updated_at: null },
    { listeners_visible: 1, revision: 1, updated_at: -1 }, { listeners_visible: 1, revision: 1, updated_at: 'invalid-date' }]) {
    const env = { CMS_DB: { prepare: () => ({ first: async () => row }) } };
    assert.equal(await visibility.visible(env), false);
    await assert.rejects(visibility.status(env), errorCode('cms_storage_unavailable', 503));
  }
});
