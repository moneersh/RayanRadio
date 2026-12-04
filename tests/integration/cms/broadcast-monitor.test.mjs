import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { BROADCAST_MONITOR_ENDPOINT, BROADCAST_REPOSITORY, BROADCAST_REPOSITORY_ID, BROADCAST_WORKFLOW_REF,
  isSafeBroadcastPath, validateBroadcastSnapshot } from '../../../shared/broadcast-monitor.mjs';
import { createBroadcastAuthenticator, createBroadcastMonitor, parseBroadcastRunQuery } from '../../../server/cms/broadcast-monitor.mjs';

const { URL, URLSearchParams, Request } = globalThis;
const at = Date.parse('2026-12-04T12:00:00.000Z');
const iso = offset => new Date(at + offset).toISOString();
const migration = readFileSync(new URL('../../../deployment/cms/migrations/0011_broadcast_monitor.sql', import.meta.url), 'utf8');
const code = (name, status) => error => error.code === name && error.status === status;
const task = (change = {}) => ({ id: 'a'.repeat(32), path: 'Music/Arabic/أغنية.mp3', from: null, type: 'copy', side: 'ftp', sourceSide: 'drive', status: 'queued', bytes: 123, reason: null, ...change });
const snapshot = (change = {}) => ({ version: 1, serviceId: 332, runId: '47272321900', attempt: 1, sequence: 1, mode: 'apply', status: 'starting', phase: 'setup',
  startedAt: iso(0), updatedAt: iso(0), finishedAt: null, scanAt: null, checkpointRevision: null,
  counts: { total: 0, queued: 0, running: 0, verified: 0, failed: 0, blocked: 0, waiting: 0 }, items: [], truncated: false, error: null,
  storage: { usedBytes: null, warning: null }, ...change });
const planned = change => snapshot({ status: 'running', phase: 'planning', scanAt: iso(0), checkpointRevision: 12,
  counts: { total: 1, queued: 1, running: 0, verified: 0, failed: 0, blocked: 0, waiting: 0 }, items: [task()], ...change });
const identity = value => ({ runId: value.runId, attempt: value.attempt });

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args),
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...values) }; },
  });
  let queue = Promise.resolve();
  const db = { prepare: sql => statement(sql), batch(statements) {
    const work = queue.then(async () => {
      sqlite.exec('BEGIN');
      try { const rows = []; for (const item of statements) rows.push(await item.all()); sqlite.exec('COMMIT'); return rows; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    });
    queue = work.catch(() => {});
    return work;
  } };
  let clock = at;
  const monitor = createBroadcastMonitor({ now: () => clock });
  const env = { CMS_DB: db };
  return { sqlite, monitor, env, tick: value => { clock += value; },
    ingest: input => monitor.ingest(env, input, identity(input)), read: selected => monitor.read(env, selected) };
}

test('canonical snapshot makes fresh allowlisted copies and permits setup, dry-run plans and ambiguous conflicts', () => {
  const input = planned();
  const parsed = validateBroadcastSnapshot(input);
  assert.deepEqual(parsed, input);
  assert.notEqual(parsed, input); assert.notEqual(parsed.counts, input.counts); assert.notEqual(parsed.items[0], input.items[0]);
  assert.equal(validateBroadcastSnapshot(snapshot()).scanAt, null);
  assert.equal(validateBroadcastSnapshot(planned({ mode: 'dry-run', status: 'complete', phase: 'complete', finishedAt: iso(0) })).counts.queued, 1);
  const blocked = planned({ items: [task({ type: 'blocked', status: 'blocked', side: 'both', reason: 'conflict' })],
    counts: { total: 1, queued: 0, running: 0, verified: 0, failed: 0, blocked: 1, waiting: 0 } });
  assert.equal(validateBroadcastSnapshot(blocked).items[0].side, 'both');
});

test('privacy boundary rejects extra/raw fields, unsafe paths, unbounded/contradictory values and false completion', () => {
  for (const path of ['/Music/a.mp3', '../a.mp3', 'Music/../a.mp3', 'Music//a.mp3', 'Music\\a.mp3', 'https://private/a.mp3', '.rayan-sync/recovery/a.mp3', 'Music/.secret', 'Music/temp/a.mp3', 'a.part', 'a\nsecret', 'Music/%2e%2e/a.mp3', 'Music/\u202ehidden.mp3', 'a'.repeat(513)]) {
    assert.equal(isSafeBroadcastPath(path), false, path);
    assert.throws(() => validateBroadcastSnapshot(planned({ items: [task({ path })] })), /invalid_snapshot/);
  }
  for (const input of [snapshot({ secret: 'not-permitted' }), snapshot({ counts: { ...snapshot().counts, secret: 1 } }),
    planned({ items: [task({ rawProviderError: 'private' })] }), planned({ items: [task({ side: 'both' })] }),
    planned({ items: [task({ sourceSide: 'secret' })] }), planned({ items: [task({ reason: 'raw_provider_error' })] }),
    snapshot({ runId: 'private-host' }), snapshot({ runId: '1'.repeat(21) }), snapshot({ attempt: 1001 }), snapshot({ sequence: 0 }),
    snapshot({ updatedAt: '2026-12-04T12:00:00Z' }), snapshot({ updatedAt: iso(-1) }), snapshot({ scanAt: iso(1) }),
    snapshot({ status: 'complete' }), snapshot({ finishedAt: iso(0) }), snapshot({ counts: { ...snapshot().counts, total: 1 } }),
    planned({ truncated: true }), planned({ items: [], truncated: false }),
    planned({ items: [task(), task()] }), snapshot({ storage: { usedBytes: -1, warning: false } }),
    snapshot({ error: { code: 'raw_error', phase: 'setup', class: 'unknown' } })]) {
    assert.throws(() => validateBroadcastSnapshot(input), /invalid_snapshot/);
  }
  const items = Array.from({ length: 101 }, (_, index) => task({ id: index.toString(16).padStart(16, '0') }));
  assert.throws(() => validateBroadcastSnapshot(planned({ items, counts: { ...planned().counts, total: 101, queued: 101 } })), /invalid_snapshot/);
  const omitted = validateBroadcastSnapshot(planned({ items: [], truncated: true }));
  assert.equal(omitted.counts.total, 1, 'Redacted detail must retain the full planned count');
});

test('strict selected-run query accepts only a complete bounded numeric pair', () => {
  assert.equal(parseBroadcastRunQuery(new URLSearchParams()), null);
  assert.deepEqual(parseBroadcastRunQuery(new URLSearchParams('runId=47272321900&attempt=2')), { runId: '47272321900', attempt: 2 });
  for (const query of ['runId=1', 'attempt=1', 'runId=1&attempt=0', 'runId=1&attempt=1001', 'runId=1&attempt=1.0', 'runId=1&attempt=1&attempt=2', 'runId=1&runId=2&attempt=1', 'runId=1&attempt=1&url=private', 'runId=https://private&attempt=1']) {
    assert.throws(() => parseBroadcastRunQuery(new URLSearchParams(query)), code('broadcast_monitor_invalid_query', 400));
  }
});

const keyPair = await generateKeyPair('RS256');
const publicJwk = { ...await exportJWK(keyPair.publicKey), kid: 'local-monitor-test', alg: 'RS256', use: 'sig' };
const authenticate = createBroadcastAuthenticator({ resolveKeys: createLocalJWKSet({ keys: [publicJwk] }), now: () => at });
async function signed(claims = {}, key = keyPair.privateKey) {
  return new SignJWT({ iss: 'https://token.actions.githubusercontent.com', aud: BROADCAST_MONITOR_ENDPOINT,
    sub: `repo:${BROADCAST_REPOSITORY}:ref:refs/heads/main`, iat: at / 1000, nbf: at / 1000 - 5, exp: at / 1000 + 300,
    repository: BROADCAST_REPOSITORY, repository_id: BROADCAST_REPOSITORY_ID, workflow_ref: BROADCAST_WORKFLOW_REF,
    ref: 'refs/heads/main', event_name: 'schedule', runner_environment: 'github-hosted', run_id: '47272321900', run_attempt: '1', ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'local-monitor-test' }).sign(key);
}
const authRequest = token => new Request(BROADCAST_MONITOR_ENDPOINT, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

test('real RSA OIDC signatures and exact repository/workflow/main hosted-run claims bind machine identity', async () => {
  assert.deepEqual(await authenticate(authRequest(await signed())), { runId: '47272321900', attempt: 1 });
  assert.deepEqual(await authenticate(authRequest(await signed({ event_name: 'workflow_dispatch', run_attempt: '2' }))), { runId: '47272321900', attempt: 2 });
  await assert.rejects(authenticate(authRequest()), code('broadcast_monitor_auth_required', 401));
  for (const claims of [{ iss: 'https://attacker.example' }, { aud: 'https://other.example' }, { aud: [BROADCAST_MONITOR_ENDPOINT] },
    { repository: 'attacker/RayanRadio' }, { repository_id: '1' }, { repository_id: 1448766914 },
    { workflow_ref: BROADCAST_WORKFLOW_REF.replace('broadcast-sync.yml', 'other.yml') },
    { workflow_ref: BROADCAST_WORKFLOW_REF.replace('main', 'branch') }, { ref: 'refs/pull/1/merge' },
    { event_name: 'pull_request' }, { runner_environment: 'self-hosted' }, { run_id: 47272321900 }, { run_id: 'private' },
    { run_attempt: '1001' }, { run_attempt: 1 }, { exp: at / 1000 - 10 }, { iat: at / 1000 - 1000 }, { nbf: at / 1000 + 60 },
    { exp: at / 1000 + 901 }, { workflow_ref: undefined }]) {
    await assert.rejects(authenticate(authRequest(await signed(claims))), code('broadcast_monitor_auth_invalid', 403));
  }
  const otherKey = await generateKeyPair('RS256');
  await assert.rejects(authenticate(authRequest(await signed({}, otherKey.privateKey))), code('broadcast_monitor_auth_invalid', 403));
  const token = await signed();
  await assert.rejects(authenticate(authRequest(token.slice(0, -8) + 'invalid!')), code('broadcast_monitor_auth_invalid', 403));
});

test('empty configured store is no-data, missing/unavailable/corrupt stores fail explicitly', async () => {
  const context = fixture();
  try {
    const empty = await context.read();
    assert.equal(empty.latest, null); assert.equal(empty.selected, null); assert.deepEqual(empty.runs, []);
    for (const env of [{}, { CMS_DB: {} }]) await assert.rejects(context.monitor.read(env), code('cms_storage_not_configured', 503));
    const unavailable = { CMS_DB: { prepare() { throw new Error('private failure'); }, batch() {} } };
    await assert.rejects(context.monitor.read(unavailable), code('broadcast_monitor_storage_unavailable', 503));
    await assert.rejects(context.read({ runId: '99', attempt: 1 }), code('broadcast_monitor_run_not_found', 404));
    await context.ingest(snapshot());
    context.sqlite.prepare("UPDATE cms_broadcast_monitor_runs SET snapshot_json='{}'").run();
    await assert.rejects(context.read(), code('broadcast_monitor_storage_unavailable', 503));
  } finally { context.sqlite.close(); }
});

test('accepted sequences persist across factories; duplicates/out-of-order do not refresh receipt; terminal result is frozen', async () => {
  const context = fixture();
  try {
    assert.deepEqual(await context.ingest(snapshot()), { accepted: true });
    const first = await context.read();
    assert.equal(first.latest.receivedAt, iso(0));
    context.tick(1000);
    assert.deepEqual(await context.ingest(snapshot()), { accepted: false });
    assert.equal((await context.read()).latest.receivedAt, iso(0));
    await assert.rejects(context.ingest(snapshot({ phase: 'preflight' })), code('broadcast_monitor_sequence_conflict', 409));
    assert.deepEqual(await context.ingest(planned({ sequence: 3, updatedAt: iso(1000) })), { accepted: true });
    assert.deepEqual(await context.ingest(planned({ sequence: 2 })), { accepted: false });
    await assert.rejects(context.ingest(planned({ sequence: 4, mode: 'dry-run', updatedAt: iso(1000) })), code('broadcast_monitor_sequence_conflict', 409));
    await assert.rejects(context.ingest(snapshot({ sequence: 4, updatedAt: iso(1000) })), code('broadcast_monitor_sequence_conflict', 409));
    await assert.rejects(context.ingest(planned({ sequence: 4 })), code('broadcast_monitor_sequence_conflict', 409));
    const final = planned({ sequence: 4, status: 'complete', phase: 'complete', updatedAt: iso(1000), finishedAt: iso(1000),
      counts: { total: 1, queued: 0, running: 0, verified: 1, failed: 0, blocked: 0, waiting: 0 }, items: [task({ status: 'verified' })] });
    await context.ingest(final);
    context.tick(1000);
    assert.deepEqual(await context.ingest(planned({ sequence: 9, updatedAt: iso(2000) })), { accepted: false });
    const reloaded = await createBroadcastMonitor({ now: () => at + 2000 }).read(context.env);
    assert.equal(reloaded.latest.status, 'complete'); assert.equal(reloaded.latest.counts.verified, 1);
    assert.equal(reloaded.latest.receivedAt, iso(1000));
    assert.equal(reloaded.runs[0].url, `https://github.com/${BROADCAST_REPOSITORY}/actions/runs/47272321900`);
    assert.equal(Object.hasOwn(reloaded.runs[0], 'items'), false);
  } finally { context.sqlite.close(); }
});

test('run claims bind payload before persistence and parallel sequences cannot replace newer progress', async () => {
  const context = fixture();
  try {
    await assert.rejects(context.monitor.ingest(context.env, snapshot(), { runId: '99', attempt: 1 }), code('broadcast_monitor_run_mismatch', 403));
    await assert.rejects(context.monitor.ingest(context.env, snapshot(), { runId: '47272321900', attempt: 2 }), code('broadcast_monitor_run_mismatch', 403));
    await assert.rejects(context.monitor.ingest(context.env, snapshot({ raw: 'private' }), identity(snapshot())), code('broadcast_monitor_invalid_snapshot', 400));
    await assert.rejects(context.ingest(snapshot({ startedAt: iso(300001), updatedAt: iso(300001) })), code('broadcast_monitor_invalid_snapshot', 400));
    await assert.rejects(context.ingest(snapshot({ updatedAt: iso(300001) })), code('broadcast_monitor_invalid_snapshot', 400));
    assert.equal((await context.read()).runs.length, 0);
    // Deliver callbacks in reverse producer order, as can happen with independently delayed HTTP requests.
    await context.ingest(planned({ sequence: 3 }));
    const results = await Promise.all([context.ingest(planned({ sequence: 2 })), context.ingest(planned({ sequence: 1 }))]);
    assert.deepEqual(results, [{ accepted: false }, { accepted: false }]);
    assert.equal((await context.read()).latest.sequence, 3);
  } finally { context.sqlite.close(); }
});

test('history keeps latest twenty logical runs and selected detail without letting a late old run become latest', async () => {
  const context = fixture();
  try {
    for (let index = 1; index <= 22; index++) {
      context.tick(1000);
      await context.ingest(planned({ runId: String(index), status: 'complete', finishedAt: iso(0) }));
    }
    let report = await context.read({ runId: '3', attempt: 1 });
    assert.equal(report.latest.runId, '22'); assert.equal(report.runs.length, 20); assert.equal(report.selected.runId, '3');
    assert.equal(report.selected.items[0].path, 'Music/Arabic/أغنية.mp3');
    assert.ok(report.runs.every(run => !Object.hasOwn(run, 'items')));
    context.tick(1000); await context.ingest(snapshot({ runId: '1' }));
    report = await context.read(); assert.equal(report.latest.runId, '22'); assert.equal(report.runs.length, 20);
    await assert.rejects(context.read({ runId: '1', attempt: 1 }), code('broadcast_monitor_run_not_found', 404));
    await context.ingest(snapshot({ runId: '22', attempt: 2 }));
    assert.equal((await context.read()).latest.attempt, 2);
    context.tick(14 * 24 * 60 * 60 * 1000 + 1);
    assert.equal((await context.read()).latest, null, 'Expired rows are never presented as a current empty queue');
    await context.ingest(snapshot({ runId: '23' }));
    assert.equal(context.sqlite.prepare('SELECT count(*) AS n FROM cms_broadcast_monitor_runs').get().n, 1);
  } finally { context.sqlite.close(); }
});
