import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createBroadcastMonitor, githubTokenRequestUrl, monitorCachePath } from '../../../scripts/broadcast/monitor.mjs';
import { BROADCAST_MONITOR_ENDPOINT, validateBroadcastSnapshot } from '../../../shared/broadcast-monitor.mjs';

const clock = Date.parse('2026-12-04T10:00:00.000Z');
const envFor = overrides => ({ BROADCAST_MONITOR_ENABLED: 'true', BROADCAST_MIRROR_ENABLED: 'true', GITHUB_REPOSITORY: 'moneersh/RayanRadio', GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_RUN_ID: '47271673848', GITHUB_RUN_ATTEMPT: '1', BROADCAST_REQUESTED_MODE: 'apply', ACTIONS_ID_TOKEN_REQUEST_URL: 'https://vstoken.actions.githubusercontent.com/_apis/token?api-version=2', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'PRIVATE_REQUEST_TOKEN', ...overrides });
const jwt = expiry => `header.${Buffer.from(JSON.stringify({ exp: Math.floor(expiry / 1000) })).toString('base64url')}.signature`;
function receiver(now = () => clock) {
  const posts = [], tokenRequests = [];
  const fetchImpl = async (url, options) => {
    assert.equal(options.redirect, 'error');
    if (new URL(url).hostname === 'vstoken.actions.githubusercontent.com') {
      tokenRequests.push({ url, options });
      assert.equal(new URL(url).searchParams.get('audience'), BROADCAST_MONITOR_ENDPOINT);
      return Response.json({ value: jwt(now() + 300_000) });
    }
    assert.equal(url, BROADCAST_MONITOR_ENDPOINT);
    assert.equal(options.method, 'POST');
    assert.match(options.headers.Authorization, /^Bearer header\./);
    const body = JSON.parse(options.body);
    posts.push(validateBroadcastSnapshot(body));
    assert.ok(Buffer.byteLength(options.body) <= 128 * 1024);
    return Response.json({ accepted: true });
  };
  return { posts, tokenRequests, fetchImpl };
}
const operation = (index = 0) => ({ type: 'copy', side: 'ftp', sourceSide: 'drive', path: `Music/recording-${index}.mp3`, size: 123, expected: { secret: 'PRIVATE_EXPECTED' }, md5: 'PRIVATE_HASH', sourcePath: 'PRIVATE_RAW_SOURCE' });

test('publisher is opt-in and refuses untrusted identities and token hosts without sending credentials', async () => {
  let requests = 0;
  for (const override of [{ BROADCAST_MONITOR_ENABLED: 'false' }, { BROADCAST_MIRROR_ENABLED: 'false' }, { GITHUB_REF: 'refs/heads/feature' }, { GITHUB_REPOSITORY: 'other/repo' }, { GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_RUN_ID: '../1' }, { GITHUB_RUN_ATTEMPT: '1001' }]) {
    const monitor = createBroadcastMonitor({ env: envFor(override), fetchImpl: async () => { requests++; }, now: () => clock });
    await monitor.start(); await monitor.finish();
  }
  assert.equal(requests, 0);
  assert.equal(githubTokenRequestUrl('https://pipelines.actions.githubusercontent.com/token').hostname, 'pipelines.actions.githubusercontent.com');
  for (const url of ['http://vstoken.actions.githubusercontent.com/token', 'https://vstoken.actions.githubusercontent.com.evil.invalid/token', 'https://user@vstoken.actions.githubusercontent.com/token', 'https://vstoken.actions.githubusercontent.com:444/token']) assert.throws(() => githubTokenRequestUrl(url));
  const monitor = createBroadcastMonitor({ env: envFor({ ACTIONS_ID_TOKEN_REQUEST_URL: 'https://evil.invalid/token' }), fetchImpl: async () => { requests++; }, now: () => clock });
  await monitor.start(); await monitor.finish();
  assert.equal(requests, 0);
});

test('snapshots show real queue/current/verified/failed state and redact raw operation and provider fields', async () => {
  const received = receiver();
  const monitor = createBroadcastMonitor({ env: envFor(), ...received, now: () => clock });
  await monitor.start();
  await monitor.observe({ kind: 'plan', phase: 'planning', checkpointRevision: 12, usedBytes: 500, storageWarning: false, plan: { operations: [operation(1), operation(2)], conflicts: [], deferred: [] } });
  await monitor.flush();
  assert.equal(received.posts.at(-1).counts.queued, 2);
  await monitor.observe({ kind: 'operation-start', phase: 'copy', operation: operation(1) });
  await monitor.flush();
  assert.equal(received.posts.at(-1).counts.running, 1);
  await monitor.observe({ kind: 'operation-verified', phase: 'copy', operation: operation(1) });
  await monitor.observe({ kind: 'operation-start', phase: 'copy', operation: operation(2) });
  await monitor.observe({ kind: 'failure', phase: 'copy', stderr: 'PRIVATE_PROVIDER_ERROR' });
  await monitor.finish({ status: 'failed', failureClass: 'connection' }, new Error('PRIVATE_PROVIDER_ERROR'));
  const last = received.posts.at(-1);
  assert.deepEqual(last.counts, { total: 2, queued: 0, running: 0, verified: 1, failed: 1, blocked: 0, waiting: 0 });
  assert.equal(last.status, 'failed');
  assert.deepEqual(last.error, { code: 'sync_failed', phase: 'copy', class: 'connection' });
  assert.equal(last.checkpointRevision, 12);
  assert.equal(JSON.stringify(received.posts).includes('PRIVATE_'), false);
  assert.ok(received.posts.every((post, index) => index === 0 || post.sequence > received.posts[index - 1].sequence));
  assert.equal(received.tokenRequests.length, 1);
});

test('truncated and unsafe display rows retain full counts and ambiguous blocking/waiting sides', async () => {
  const received = receiver();
  const monitor = createBroadcastMonitor({ env: envFor({ BROADCAST_REQUESTED_MODE: 'dry-run' }), ...received, now: () => clock });
  await monitor.start();
  await monitor.observe({ kind: 'plan', phase: 'planning', plan: {
    operations: [...Array.from({ length: 104 }, (_, index) => operation(index)), { ...operation(105), path: '.rayan-sync/recovery/private.mp3' }, { ...operation(106), path: 'Music/%2f.mp3' }],
    conflicts: [{ path: 'Music/conflict.mp3', reason: 'simultaneous_edits', raw: 'PRIVATE_REASON' }], deferred: [{ path: 'Music/wait.mp3', reason: 'waiting_for_stable_source' }],
  } });
  await monitor.finish({ status: 'dry-run-complete' });
  const last = received.posts.at(-1);
  assert.equal(last.status, 'complete');
  assert.deepEqual(last.counts, { total: 108, queued: 106, running: 0, verified: 0, failed: 0, blocked: 1, waiting: 1 });
  assert.equal(last.items.length, 100);
  assert.equal(last.truncated, true);
  assert.equal(last.items.find(item => item.type === 'blocked').side, 'both');
  // Queued rows take display priority over waiting rows; the latter remain in full counts.
  assert.equal(JSON.stringify(last).includes('.rayan-sync'), false);
  assert.equal(JSON.stringify(last).includes('%2f'), false);
});

test('only the transfer job gets OIDC permission, with setup reporting before tools and an always-run finalizer before cleanup', async () => {
  const workflow = await readFile(new URL('../../../.github/workflows/broadcast-sync.yml', import.meta.url), 'utf8');
  const [beforeTransfer, transfer] = workflow.split('\n  transfer:');
  assert.equal(beforeTransfer.includes('id-token: write'), false);
  assert.match(transfer, /permissions:\n\s+contents: read\n\s+id-token: write/);
  assert.match(transfer, /BROADCAST_MONITOR_ENABLED: 'true'/);
  const setup = transfer.indexOf('node scripts/broadcast/monitor.mjs start');
  const tools = transfer.indexOf('name: Install audio probe');
  const finalizer = transfer.indexOf('name: Finalize transfer report');
  const cleanup = transfer.indexOf('name: Remove private transfer workspace');
  assert.ok(setup > 0 && tools > setup && finalizer > tools && cleanup > finalizer);
  assert.match(transfer.slice(finalizer, cleanup), /if: always\(\)/);
  assert.match(transfer.slice(cleanup), /if: always\(\)/);
  assert.ok(transfer.slice(cleanup).includes('node scripts/broadcast/monitor.mjs clean'));
  assert.equal((workflow.match(/shared\/broadcast-monitor\.mjs/g) || []).length, 2);
});

test('long Unicode detail paths are trimmed by UTF-8 body size while complete queue counts remain available', async () => {
  const received = receiver();
  const monitor = createBroadcastMonitor({ env: envFor(), ...received, now: () => clock });
  const name = '🎵'.repeat(230);
  await monitor.start();
  await monitor.observe({ kind: 'plan', phase: 'planning', plan: { operations: Array.from({ length: 100 }, (_, index) => ({
    ...operation(index), path: `Music/${name}${index}.mp3`, from: `Archive/${name}${index}.mp3`,
  })), conflicts: [], deferred: [] } });
  await monitor.finish({ status: 'complete' });
  const last = received.posts.at(-1);
  assert.equal(last.status, 'complete');
  assert.equal(last.counts.queued, 100);
  assert.ok(last.items.length > 0 && last.items.length < 100);
  assert.equal(last.truncated, true);
});

test('a saved pending-journal plan is visible without claiming a fresh library inventory scan', async () => {
  const received = receiver();
  const monitor = createBroadcastMonitor({ env: envFor({ BROADCAST_REQUESTED_MODE: 'dry-run' }), ...received, now: () => clock });
  await monitor.start();
  await monitor.observe({ kind: 'plan', phase: 'access', scanned: false, plan: { operations: [operation()], conflicts: [], deferred: [] } });
  await monitor.finish({ status: 'dry-run-complete' });
  assert.equal(received.posts.at(-1).counts.queued, 1);
  assert.equal(received.posts.at(-1).scanAt, null);
  assert.equal(received.posts.at(-1).counts.verified, 0);
});

test('heartbeat updates receipt snapshots without inventing progress and refreshes short-lived OIDC tokens', async () => {
  let current = clock, heartbeat, stopped = false;
  const received = receiver(() => current);
  const monitor = createBroadcastMonitor({ env: envFor(), ...received, now: () => current,
    setIntervalFn: (callback, interval) => { assert.equal(interval, 20_000); heartbeat = callback; return 1; }, clearIntervalFn: () => { stopped = true; } });
  await monitor.start();
  const initial = received.posts.at(-1);
  current += 250_000;
  heartbeat(); await monitor.flush();
  const later = received.posts.at(-1);
  assert.deepEqual(later.counts, initial.counts);
  assert.equal(later.scanAt, null);
  assert.ok(later.updatedAt > initial.updatedAt);
  assert.equal(received.tokenRequests.length, 2);
  await monitor.finish({ status: 'complete' });
  assert.equal(stopped, true);
});

test('unresponsive token/receiver requests are bounded and never reject observer or finalization', async () => {
  const monitor = createBroadcastMonitor({ env: envFor(), now: () => clock, requestTimeoutMs: 10, flushTimeoutMs: 40, fetchImpl: async () => new Promise(() => {}) });
  const began = Date.now();
  await monitor.start();
  await monitor.observe({ kind: 'plan', phase: 'planning', plan: { operations: [operation()], conflicts: [], deferred: [] } });
  await monitor.finish({ status: 'complete' });
  assert.ok(Date.now() - began < 1000);
});

test('workflow finalizer preserves cached terminal outcomes and nonterminal queue counts in private 0600 cache', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-monitor-test-'));
  try {
    const env = envFor({ RUNNER_TEMP: folder });
    const received = receiver();
    const monitor = createBroadcastMonitor({ env, ...received, now: () => clock });
    await monitor.start();
    await monitor.observe({ kind: 'plan', phase: 'planning', plan: { operations: [operation()], conflicts: [], deferred: [] } });
    await monitor.flush(); monitor.close();
    const file = monitorCachePath(env);
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    const finalizer = createBroadcastMonitor({ env, ...received, now: () => clock });
    await finalizer.finalizeJob('failure');
    const cached = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(cached.status, 'failed');
    assert.equal(cached.error.code, 'job_failed');
    assert.equal(cached.counts.queued, 1);
    const sent = received.posts.length;
    await createBroadcastMonitor({ env, ...received, now: () => clock }).finalizeJob('success');
    assert.equal(received.posts.length, sent + 1, 'The always finalizer safely retries an identical cached terminal snapshot');
    assert.deepEqual(received.posts.at(-1), cached);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), cached);
    await writeFile(file, JSON.stringify({ ...cached, status: 'running', finishedAt: null, error: null }), { mode: 0o600 });
    await createBroadcastMonitor({ env, ...received, now: () => clock }).finalizeJob('cancelled');
    assert.equal(received.posts.at(-1).error.code, 'cancelled');
    assert.equal(received.posts.at(-1).counts.queued, 1);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('an unavailable final POST is retried identically without replacing verified engine success with job failure', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-monitor-terminal-'));
  try {
    const env = envFor({ RUNNER_TEMP: folder });
    const received = receiver();
    let rejectTerminal = true;
    const fetchImpl = async (url, options) => {
      const response = await received.fetchImpl(url, options);
      if (options.method === 'POST' && JSON.parse(options.body).status === 'complete' && rejectTerminal) return new Response(null, { status: 503 });
      return response;
    };
    const monitor = createBroadcastMonitor({ env, fetchImpl, now: () => clock });
    await monitor.start();
    await monitor.observe({ kind: 'operation-verified', phase: 'copy', operation: operation() });
    await monitor.finish({ status: 'complete' });
    const terminal = received.posts.at(-1);
    assert.equal(terminal.counts.verified, 1);
    rejectTerminal = false;
    await createBroadcastMonitor({ env, fetchImpl, now: () => clock }).finalizeJob('failure');
    assert.deepEqual(received.posts.at(-1), terminal);
    assert.equal(received.posts.at(-1).status, 'complete');
    assert.deepEqual(JSON.parse(await readFile(monitorCachePath(env), 'utf8')), terminal);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
