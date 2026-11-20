import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { D1ContactStore } from '../../../server/contact/d1-store.mjs';
import { ContactError } from '../../../server/contact/errors.mjs';

const migrationDirectory = new URL('../../../deployment/cloudflare/migrations/', import.meta.url);
const migrations = readdirSync(migrationDirectory).filter(name => name.endsWith('.sql')).sort()
  .map(name => readFileSync(new URL(name, migrationDirectory), 'utf8'));
const HOUR = 3600000;

// Models D1's async statement API and serial, atomic batch guarantee using
// actual SQLite triggers/constraints. BEGIN is used only by this test adapter.
function d1Adapter(sqlite) {
  let queue = Promise.resolve();
  const executed = [];
  function schedule(fn) {
    const task = queue.then(() => fn());
    queue = task.catch(() => {});
    return task.catch(error => { throw new Error('D1_ERROR: statement failed', { cause: error }); });
  }
  function execute(statement) {
    executed.push(statement);
    const results = sqlite.prepare(statement.sql).all(...statement.values).map(row => ({ ...row }));
    return { success: true, results, meta: { changes: sqlite.prepare('SELECT changes() AS total').get().total } };
  }
  function prepare(sql, values = []) {
    return {
      sql, values,
      bind(...bound) { return prepare(sql, bound); },
      first() { return schedule(() => execute(this).results[0] || null); },
      all() { return schedule(() => execute(this)); },
      run() { return schedule(() => execute(this)); },
    };
  }
  return {
    executed,
    prepare,
    batch(statements) {
      return schedule(() => {
        sqlite.exec('BEGIN IMMEDIATE');
        try {
          const results = statements.map(execute);
          sqlite.exec('COMMIT');
          return results;
        } catch (error) { sqlite.exec('ROLLBACK'); throw error; }
      });
    },
  };
}

function fixture(t, { persistent = false, migrationCount = migrations.length } = {}) {
  const directory = persistent ? mkdtempSync(path.join(tmpdir(), 'rayan-contact-d1-')) : null;
  const filename = directory ? path.join(directory, 'test.sqlite') : ':memory:';
  let sqlite = new DatabaseSync(filename);
  sqlite.exec('PRAGMA foreign_keys=ON');
  for (const migration of migrations.slice(0, migrationCount)) sqlite.exec(migration);
  const clock = { value: Date.parse('2026-11-15T12:00:00Z') };
  const now = () => clock.value;
  let binding = d1Adapter(sqlite);
  let store = new D1ContactStore(binding, { now });
  const f = {
    clock,
    get sqlite() { return sqlite; },
    get store() { return store; },
    get lastStatement() { return binding.executed.at(-1); },
    other() { return new D1ContactStore(binding, { now }); },
    advance(ms) { clock.value += ms; },
    async accept(overrides = {}, metadata = {}) {
      const input = { category: 'general', name: 'Rayan Listener', email: 'listener@example.com', phone: '', message: 'A test inquiry with enough detail.', ...overrides };
      const meta = { submissionId: crypto.randomUUID(), payloadHash: 'test-payload-hash', ipHash: 'test-ip-hash', challengeNonce: crypto.randomUUID(), ...metadata };
      return { ...(await store.accept(input, meta)), input, meta };
    },
    reopen() {
      assert.ok(directory, 'Use a persistent fixture for restart tests');
      sqlite.close();
      sqlite = new DatabaseSync(filename);
      sqlite.exec('PRAGMA foreign_keys=ON');
      binding = d1Adapter(sqlite);
      store = new D1ContactStore(binding, { now });
    },
  };
  t.after(() => { sqlite.close(); if (directory) rmSync(directory, { recursive: true, force: true }); });
  return f;
}

const action = (f, reference, kind) => ({ ...f.sqlite.prepare('SELECT * FROM actions WHERE reference=? AND kind=?').get(reference, kind) });
const count = (f, table) => f.sqlite.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total;
const errorIs = (status, code) => error => error instanceof ContactError && error.status === status && error.code === code;

test('D1 accepts each category atomically with one reference and three outbox actions', async t => {
  const f = fixture(t);
  for (const category of ['general', 'career', 'support']) {
    const result = await f.accept({ category, email: `${category}@example.com` });
    assert.equal(result.duplicate, false);
    assert.match(result.reference, /^RFM-20261115-[A-F\d]{16}$/);
    const saved = f.sqlite.prepare('SELECT * FROM inquiries WHERE reference=?').get(result.reference);
    assert.equal(saved.category, category);
    assert.equal(saved.message, result.input.message);
    const actions = f.sqlite.prepare('SELECT kind,status FROM actions WHERE reference=? ORDER BY kind').all(result.reference);
    assert.deepEqual(actions.map(row => [row.kind, row.status]), [['confirmation', 'pending'], ['contact', 'pending'], ['staff', 'pending']]);
  }
  assert.equal(count(f, 'inquiries'), 3);
  assert.equal(count(f, 'actions'), 9);
  assert.equal(count(f, 'rate_events'), 9);
});

test('D1 preserves optional full and yearless birthdays across restarts and background reads', async t => {
  for (const birthday of [{ day: 29, month: 2 }, { day: 29, month: 2, year: 2000 }]) {
    const f = fixture(t, { persistent: true });
    const saved = await f.accept({ birthday });
    assert.deepEqual(JSON.parse(f.sqlite.prepare('SELECT birthday FROM inquiries WHERE reference=?').get(saved.reference).birthday), birthday);
    f.reopen();
    assert.deepEqual((await f.store.ready())[0].birthday, birthday);
    assert.deepEqual(await f.store.replay(saved.meta.submissionId, saved.meta.payloadHash), { reference: saved.reference, duplicate: true });
  }
});

test('concurrent identical submissions recover one reference and consume rates once', async t => {
  const f = fixture(t);
  const meta = { submissionId: crypto.randomUUID(), payloadHash: 'same-body', ipHash: 'same-ip', challengeNonce: 'same-challenge' };
  const input = { category: 'general', name: 'Test Listener', email: 'same@example.com', phone: '', message: 'A repeat submission.' };
  const stores = [f.store, f.other()];
  const accepted = await Promise.all(Array.from({ length: 20 }, (_, index) => stores[index % 2].accept(input, meta)));
  assert.equal(new Set(accepted.map(item => item.reference)).size, 1);
  assert.equal(accepted.filter(item => !item.duplicate).length, 1);
  assert.equal(count(f, 'inquiries'), 1);
  assert.equal(count(f, 'actions'), 3);
  assert.equal(count(f, 'rate_events'), 3);
});

test('replay bypasses exhausted rates and lost challenge metadata while rejecting changed content', async t => {
  const f = fixture(t);
  const first = await f.accept();
  for (let index = 0; index < 9; index++) await f.accept({ email: `other${index}@example.com` });
  await assert.rejects(f.accept({ email: 'over-limit@example.com' }), errorIs(429, 'rate_limited'));
  const replay = await f.store.accept(first.input, { ...first.meta, challengeNonce: 'lost-challenge' });
  assert.deepEqual(replay, { reference: first.reference, duplicate: true });
  assert.deepEqual(await f.store.replay(first.meta.submissionId, first.meta.payloadHash), replay);
  await assert.rejects(f.store.accept(first.input, { ...first.meta, payloadHash: 'changed-body' }), errorIs(409, 'submission_conflict'));
  await assert.rejects(f.store.replay(first.meta.submissionId, 'changed-body'), errorIs(409, 'submission_conflict'));
  assert.equal(await f.store.replay('not-saved', 'hash'), null);
  assert.equal(count(f, 'inquiries'), 10);
});

test('reusing one challenge for another submission is rejected before consuming another quota', async t => {
  const f = fixture(t);
  const first = await f.accept();
  await assert.rejects(f.accept({ email: 'different@example.com' }, { challengeNonce: first.meta.challengeNonce }), errorIs(400, 'challenge_used'));
  assert.equal(count(f, 'inquiries'), 1);
  assert.equal(count(f, 'actions'), 3);
  assert.equal(count(f, 'rate_events'), 3);
});

test('concurrent new submissions cannot pass the per-IP hourly limit together', async t => {
  const f = fixture(t);
  const results = await Promise.allSettled(Array.from({ length: 20 }, (_, index) => f.accept({ email: `person${index}@example.com` })));
  assert.equal(results.filter(item => item.status === 'fulfilled').length, 10);
  for (const failure of results.filter(item => item.status === 'rejected')) assert.ok(errorIs(429, 'rate_limited')(failure.reason));
  assert.equal(count(f, 'inquiries'), 10);
  assert.equal(count(f, 'actions'), 30);
});

test('D1 limits per email hourly and daily across differing IP addresses', async t => {
  const f = fixture(t);
  for (let index = 0; index < 10; index++) await f.accept({}, { ipHash: `ip-${index}` });
  await assert.rejects(f.accept({}, { ipHash: 'other-ip' }), errorIs(429, 'rate_limited'));
  f.advance(HOUR + 1);
  for (let index = 0; index < 10; index++) await f.accept({}, { ipHash: `new-ip-${index}` });
  assert.equal(count(f, 'inquiries'), 20);
  // Isolate the daily ceiling after the hourly window has cleared.
  f.advance(HOUR + 1);
  await assert.rejects(f.accept({}, { ipHash: 'another-ip' }), errorIs(429, 'rate_limited'));
  f.advance(24 * HOUR);
  await f.accept({}, { ipHash: 'later-ip' });
});

test('D1 per-IP daily limit survives hourly windows', async t => {
  const f = fixture(t);
  for (let hour = 0; hour < 2; hour++) {
    for (let index = 0; index < 10; index++) await f.accept({ email: `person-${hour}-${index}@example.com` });
    f.advance(HOUR + 1);
  }
  await assert.rejects(f.accept({ email: 'over-limit@example.com' }), errorIs(429, 'rate_limited'));
  assert.equal(count(f, 'inquiries'), 20);
});

test('upgrading existing D1 data preserves inquiries, actions and quota history under the new limits', async t => {
  const f = fixture(t, { migrationCount: 1 });
  const first = await f.accept();
  for (let index = 0; index < 2; index++) await f.accept();
  f.advance(HOUR + 1);
  for (let index = 0; index < 2; index++) await f.accept();
  await assert.rejects(f.accept(), errorIs(429, 'rate_limited'));
  assert.equal(await f.store.acquireWorker('upgrade-owner'), true);
  for (let attempt = 1; attempt <= 3; attempt++) {
    assert.equal((await f.store.beginAction(first.reference, 'confirmation', 'upgrade-owner')).attempts, attempt);
    await f.store.finishAction(first.reference, 'confirmation', { status: 'failed', error: 'google_http_429' }, 'upgrade-owner');
  }
  await assert.rejects(f.store.beginAction(first.reference, 'confirmation', 'upgrade-owner'), errorIs(429, 'rate_limited'));
  assert.ok(await f.store.beginAction(first.reference, 'staff', 'upgrade-owner'));
  await f.store.finishAction(first.reference, 'staff', { status: 'done', resultId: 'existing-message' }, 'upgrade-owner');
  const snapshot = () => ['inquiries', 'actions', 'rate_events'].map(table => f.sqlite.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()
    .map(({ birthday, ...row }) => row));
  const before = snapshot();
  for (const migration of migrations.slice(1)) f.sqlite.exec(migration);
  assert.deepEqual(snapshot(), before);
  assert.ok(f.sqlite.prepare('SELECT birthday FROM inquiries').all().every(row => row.birthday === null));
  assert.deepEqual(await f.store.replay(first.meta.submissionId, first.meta.payloadHash), { reference: first.reference, duplicate: true });
  assert.equal((await f.store.beginAction(first.reference, 'confirmation', 'upgrade-owner')).attempts, 4);
  await f.store.finishAction(first.reference, 'confirmation', { status: 'done', resultId: 'upgraded-message' }, 'upgrade-owner');
  await f.store.releaseWorker('upgrade-owner');
  // Two existing submissions still count in this hour; all five count today.
  for (let index = 0; index < 8; index++) await f.accept({}, { ipHash: `upgrade-ip-${index}` });
  await assert.rejects(f.accept({}, { ipHash: 'upgrade-hour-over' }), errorIs(429, 'rate_limited'));
  f.advance(HOUR + 1);
  for (let index = 0; index < 7; index++) await f.accept({}, { ipHash: `upgrade-day-ip-${index}` });
  assert.equal(count(f, 'inquiries'), 20);
  await assert.rejects(f.accept({}, { ipHash: 'upgrade-day-over' }), errorIs(429, 'rate_limited'));
  assert.equal(action(f, first.reference, 'staff').result_id, 'existing-message');
});

test('D1 global daily acceptance limit is atomic across unique emails and IPs', async t => {
  const f = fixture(t);
  for (let index = 0; index < 200; index++) await f.accept({ email: `global${index}@example.com` }, { ipHash: `global-ip-${index}` });
  await assert.rejects(f.accept({ email: 'global-over@example.com' }, { ipHash: 'global-over-ip' }), errorIs(429, 'rate_limited'));
  assert.equal(count(f, 'inquiries'), 200);
  assert.equal(count(f, 'actions'), 600);
});

test('challenge issuance is durable and concurrently limited to 30 per rolling hour', async t => {
  const f = fixture(t, { persistent: true });
  const other = f.other();
  const results = await Promise.allSettled(Array.from({ length: 35 }, (_, index) => (index % 2 ? other : f.store).consumeChallengeRate('challenge-ip')));
  assert.equal(results.filter(item => item.status === 'fulfilled').length, 30);
  for (const failure of results.filter(item => item.status === 'rejected')) assert.ok(errorIs(429, 'rate_limited')(failure.reason));
  f.reopen();
  await assert.rejects(f.store.consumeChallengeRate('challenge-ip'), errorIs(429, 'rate_limited'));
  f.advance(HOUR + 1);
  await f.store.consumeChallengeRate('challenge-ip');
  f.advance(49 * HOUR);
  await f.store.consumeChallengeRate('challenge-ip');
  assert.equal(count(f, 'rate_events'), 1);
});

test('an outbox failure rolls back the inquiry and all quota events with sanitized errors', async t => {
  const f = fixture(t);
  f.sqlite.exec("CREATE TRIGGER simulated_outbox_failure BEFORE INSERT ON actions WHEN NEW.kind='confirmation' BEGIN SELECT RAISE(ABORT,'private database detail'); END;");
  await assert.rejects(f.accept(), error => errorIs(503, 'storage_unavailable')(error) && !error.message.includes('private'));
  assert.equal(count(f, 'inquiries'), 0);
  assert.equal(count(f, 'actions'), 0);
  assert.equal(count(f, 'rate_events'), 0);
});

test('all D1 operations sanitize unexpected binding failures', async () => {
  const broken = { prepare() { throw new Error('secret SQL / customer data'); } };
  const store = new D1ContactStore(broken);
  await assert.rejects(store.replay('id', 'hash'), error => errorIs(503, 'storage_unavailable')(error) && !error.message.includes('secret'));
  await assert.rejects(store.acquireWorker('owner'), errorIs(503, 'storage_unavailable'));
});

test('ready returns one eligible inquiry and skips completed, review and deferred work', async t => {
  const f = fixture(t);
  const first = await f.accept();
  f.advance(1);
  const second = await f.accept({ email: 'second@example.com' });
  assert.deepEqual((await f.store.ready()).map(item => item.reference), [first.reference]);
  f.sqlite.prepare("UPDATE actions SET status='review' WHERE reference=?").run(first.reference);
  assert.deepEqual((await f.store.ready()).map(item => item.reference), [second.reference]);
  f.sqlite.prepare('UPDATE actions SET available_at=? WHERE reference=?').run(f.clock.value + HOUR, second.reference);
  assert.deepEqual(await f.store.ready(), []);
  f.advance(HOUR);
  assert.equal((await f.store.ready()).length, 1);
  f.sqlite.prepare("UPDATE actions SET status='done' WHERE reference=?").run(second.reference);
  assert.deepEqual(await f.store.ready(), []);
});

test('hasReady checks due pending or failed actions through the index without loading inquiries', async t => {
  const f = fixture(t);
  assert.equal(await f.store.hasReady(), false);
  const { reference } = await f.accept();
  assert.equal(await f.store.hasReady(), true);
  f.sqlite.prepare("UPDATE actions SET status='failed', available_at=? WHERE reference=?").run(f.clock.value + HOUR, reference);
  assert.equal(await f.store.hasReady(), false);
  f.advance(HOUR);
  assert.equal(await f.store.hasReady(), true);
  for (const status of ['processing', 'done', 'review']) {
    f.sqlite.prepare('UPDATE actions SET status=? WHERE reference=?').run(status, reference);
    assert.equal(await f.store.hasReady(), false);
  }
  const statement = f.lastStatement;
  assert.match(statement.sql, /^SELECT 1 FROM actions/);
  const plan = f.sqlite.prepare(`EXPLAIN QUERY PLAN ${statement.sql}`).all(...statement.values);
  assert.ok(plan.some(row => /SEARCH.*action_ready/.test(row.detail)), 'Readiness should use the action status/time index');
});

test('the ready query uses the status/time index instead of scanning completed inquiries', async t => {
  const f = fixture(t);
  for (let index = 0; index < 50; index++) {
    const saved = await f.accept({ email: `completed${index}@example.com` }, { ipHash: `completed-ip-${index}` });
    f.sqlite.prepare("UPDATE actions SET status='done' WHERE reference=?").run(saved.reference);
  }
  const pending = await f.accept({ email: 'pending@example.com' }, { ipHash: 'pending-ip' });
  assert.equal((await f.store.ready())[0].reference, pending.reference);
  const statement = f.lastStatement;
  const plan = f.sqlite.prepare(`EXPLAIN QUERY PLAN ${statement.sql}`).all(...statement.values);
  assert.ok(plan.some(row => /SEARCH.*action_ready/.test(row.detail)), 'Eligible work should use the action status/time index');
});

test('a losing lease claimant cannot recover processing work or mutate another owner’s action', async t => {
  const f = fixture(t);
  const { reference } = await f.accept();
  assert.equal(await f.store.acquireWorker('owner-a'), true);
  const started = await f.store.beginAction(reference, 'staff', 'owner-a');
  assert.equal(started.attempts, 1);
  assert.equal(started.status, 'processing');
  assert.equal(await f.other().acquireWorker('owner-b'), false);
  assert.equal(await f.store.acquireWorker('owner-a'), false);
  assert.equal(action(f, reference, 'staff').status, 'processing');
  assert.equal(await f.store.renewWorker('owner-b'), false);
  assert.equal(await f.store.releaseWorker('owner-b'), false);
  assert.equal(await f.store.beginAction(reference, 'confirmation', 'owner-b'), null);
  assert.equal(await f.store.finishAction(reference, 'staff', { status: 'done', resultId: 'wrong' }, 'owner-b'), false);
  assert.equal(await f.store.renewWorker('owner-a'), true);
  assert.equal(action(f, reference, 'staff').status, 'processing');
});

for (const [kind, recovered] of [['staff', 'review'], ['confirmation', 'review'], ['contact', 'failed']]) {
  test(`expired ${kind} is recovered to ${recovered} only by a new fenced worker`, async t => {
    const f = fixture(t, { persistent: true });
    const { reference } = await f.accept();
    assert.equal(await f.store.acquireWorker('old-owner'), true);
    assert.ok(await f.store.beginAction(reference, kind, 'old-owner'));
    f.advance(180001);
    assert.equal(await f.store.renewWorker('old-owner'), false);
    assert.equal(await f.store.finishAction(reference, kind, { status: 'done' }, 'old-owner'), false);
    assert.equal(await f.store.acquireWorker('old-owner'), false);
    assert.equal(action(f, reference, kind).status, 'processing');
    f.reopen();
    assert.equal(await f.store.acquireWorker('new-owner'), true);
    assert.equal(action(f, reference, kind).status, recovered);
    assert.equal(action(f, reference, kind).last_error, 'worker_interrupted');
    assert.equal(action(f, reference, kind).worker_owner, null);
    assert.equal(await f.store.finishAction(reference, kind, { status: 'done', resultId: 'stale-success' }, 'old-owner'), false);
    assert.equal(await f.store.releaseWorker('old-owner'), false);
    const retry = await f.store.beginAction(reference, kind, 'new-owner');
    assert.equal(Boolean(retry), kind === 'contact');
    if (retry) assert.equal(retry.attempts, 2);
  });
}

test('global serialization permits only one processing action, even for the same owner', async t => {
  const f = fixture(t);
  const first = await f.accept();
  const second = await f.accept({ email: 'other@example.com' });
  assert.equal(await f.store.acquireWorker('owner'), true);
  const claims = await Promise.all([
    f.store.beginAction(first.reference, 'contact', 'owner'),
    f.store.beginAction(second.reference, 'contact', 'owner'),
  ]);
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(await f.store.beginAction(first.reference, 'staff', 'owner'), null);
  const claimed = claims.find(Boolean);
  assert.equal(await f.store.finishAction(claimed.reference, claimed.kind, { status: 'done', resultId: 'people/existing' }, 'owner'), true);
  assert.equal(await f.store.finishAction(claimed.reference, claimed.kind, { status: 'failed' }, 'owner'), false);
});

test('failed work respects backoff while successful work cannot be claimed again', async t => {
  const f = fixture(t);
  const { reference } = await f.accept();
  await f.store.acquireWorker('owner');
  await f.store.beginAction(reference, 'staff', 'owner');
  await f.store.finishAction(reference, 'staff', { status: 'failed', error: 'google_http_429', delay: 30000 }, 'owner');
  assert.equal(await f.store.beginAction(reference, 'staff', 'owner'), null);
  f.advance(30000);
  const retry = await f.store.beginAction(reference, 'staff', 'owner');
  assert.equal(retry.attempts, 2);
  await f.store.finishAction(reference, 'staff', { status: 'done', resultId: 'message-id' }, 'owner');
  assert.equal(await f.store.beginAction(reference, 'staff', 'owner'), null);
  assert.equal(action(f, reference, 'staff').result_id, 'message-id');
});

test('confirmation quotas are durable, defer sends, and do not block staff or Contacts actions', async t => {
  const f = fixture(t, { persistent: true });
  const { reference } = await f.accept();
  await f.store.acquireWorker('owner-a');
  for (let attempt = 1; attempt <= 10; attempt++) {
    const started = await f.store.beginAction(reference, 'confirmation', 'owner-a');
    assert.equal(started.attempts, attempt);
    await f.store.finishAction(reference, 'confirmation', { status: 'failed', error: 'google_http_429' }, 'owner-a');
  }
  assert.equal(await f.store.beginAction(reference, 'confirmation', 'owner-a'), null);
  assert.equal(action(f, reference, 'confirmation').available_at, f.clock.value + HOUR);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS total FROM rate_events WHERE bucket='confirmation'").get().total, 10);
  for (const kind of ['staff', 'contact']) {
    assert.ok(await f.store.beginAction(reference, kind, 'owner-a'));
    await f.store.finishAction(reference, kind, { status: 'done' }, 'owner-a');
  }
  f.reopen();
  f.advance(HOUR + 1);
  await f.store.acquireWorker('owner-b');
  for (let attempt = 11; attempt <= 20; attempt++) {
    assert.equal((await f.store.beginAction(reference, 'confirmation', 'owner-b')).attempts, attempt);
    await f.store.finishAction(reference, 'confirmation', { status: 'failed' }, 'owner-b');
  }
  assert.equal(await f.store.beginAction(reference, 'confirmation', 'owner-b'), null);
  f.advance(HOUR + 1);
  await f.store.acquireWorker('owner-c');
  assert.equal(await f.store.beginAction(reference, 'confirmation', 'owner-c'), null);
  assert.equal(action(f, reference, 'confirmation').attempts, 20);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS total FROM rate_events WHERE bucket='confirmation'").get().total, 20);
  f.advance(24 * HOUR);
  await f.store.acquireWorker('owner-d');
  assert.equal((await f.store.beginAction(reference, 'confirmation', 'owner-d')).attempts, 21);
});

test('contact IDs survive restart and exclude pseudo IDs without overwriting stored data', async t => {
  const f = fixture(t, { persistent: true });
  const saved = await f.accept({ name: 'Original Listener', phone: '+1 303 555 0100' });
  await f.store.acquireWorker('owner');
  await f.store.beginAction(saved.reference, 'contact', 'owner');
  await f.store.finishAction(saved.reference, 'contact', { status: 'done', resultId: 'people/valid-contact' }, 'owner');
  assert.equal(await f.store.contactId(saved.input.email), 'people/valid-contact');
  f.reopen();
  assert.equal(await f.store.contactId(saved.input.email), 'people/valid-contact');
  assert.equal(await f.store.contactId('missing@example.com'), null);
  const original = f.sqlite.prepare('SELECT name,phone FROM inquiries WHERE reference=?').get(saved.reference);
  assert.equal(original.name, 'Original Listener');
  assert.equal(original.phone, '+1 303 555 0100');
  f.sqlite.prepare("UPDATE actions SET result_id='operator-verified' WHERE reference=? AND kind='contact'").run(saved.reference);
  assert.equal(await f.store.contactId(saved.input.email), null);
});
