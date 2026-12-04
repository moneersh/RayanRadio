import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, stat, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createBroadcastMonitor, githubTokenRequestUrl, monitorCachePath } from '../../../scripts/broadcast/monitor.mjs';
import { BROADCAST_MONITOR_ENDPOINT, BROADCAST_REPOSITORY, BROADCAST_REPOSITORY_ID, BROADCAST_WORKFLOW_REF, validateBroadcastSnapshot } from '../../../shared/broadcast-monitor.mjs';

const clock = Date.parse('2026-12-04T10:00:00.000Z');
const envFor = overrides => ({ BROADCAST_MONITOR_ENABLED: 'true', BROADCAST_MIRROR_ENABLED: 'true', GITHUB_REPOSITORY: 'moneersh/RayanRadio', GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_RUN_ID: '47271673848', GITHUB_RUN_ATTEMPT: '1', BROADCAST_REQUESTED_MODE: 'apply', ACTIONS_ID_TOKEN_REQUEST_URL: 'https://vstoken.actions.githubusercontent.com/_apis/token?api-version=2', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'PRIVATE_REQUEST_TOKEN', ...overrides });
const jwt = (expiry, overrides = {}) => `header.${Buffer.from(JSON.stringify({ exp: Math.floor(expiry / 1000), iat: Math.floor(expiry / 1000) - 300,
  iss: 'https://token.actions.githubusercontent.com', aud: BROADCAST_MONITOR_ENDPOINT, repository: BROADCAST_REPOSITORY, repository_id: BROADCAST_REPOSITORY_ID,
  workflow_ref: BROADCAST_WORKFLOW_REF, ref: 'refs/heads/main', event_name: 'workflow_dispatch', runner_environment: 'github-hosted', run_id: '47271673848', run_attempt: '1', ...overrides })).toString('base64url')}.signature`;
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
    assert.equal(options.headers['User-Agent'], 'RayanFM-BroadcastSync/1.0 (+https://github.com/moneersh/RayanRadio)');
    assert.equal(/Mozilla|Chrome|Safari|Firefox/i.test(options.headers['User-Agent']), false);
    const body = JSON.parse(options.body);
    posts.push(validateBroadcastSnapshot(body));
    assert.ok(Buffer.byteLength(options.body) <= 128 * 1024);
    return Response.json({ accepted: true });
  };
  return { posts, tokenRequests, fetchImpl };
}
const operation = (index = 0) => ({ type: 'copy', side: 'ftp', sourceSide: 'drive', path: `Music/recording-${index}.mp3`, size: 123, expected: { secret: 'PRIVATE_EXPECTED' }, md5: 'PRIVATE_HASH', sourcePath: 'PRIVATE_RAW_SOURCE' });
function assertPublicDelivery(value) {
  assert.deepEqual(Object.keys(value).sort(), ['enabled', 'status', 'stage', 'code', 'httpStatus', 'attemptedSnapshots', 'deliveredSnapshots', 'lastSequence', 'receiverAccepted', 'receiverCode', 'receiverContentType', 'receiverChallenge', 'cacheStatus', 'oidcRequestUrlPresent', 'oidcRequestTokenPresent', 'tokenTtlSeconds', 'tokenLifetimeSeconds', 'tokenClaimMatches'].sort());
  assert.ok(Object.values(value.tokenClaimMatches).every(match => match === null || typeof match === 'boolean'));
  const json = JSON.stringify(value);
  for (const privateValue of ['PRIVATE_', 'Music/recording', BROADCAST_MONITOR_ENDPOINT, BROADCAST_REPOSITORY, 'header.']) assert.equal(json.includes(privateValue), false);
}

test('delivery diagnostics distinguish disabled gates, OIDC failures, receiver failures and valid acknowledgments without provider strings', async () => {
  const cases = [
    { env: { BROADCAST_MONITOR_ENABLED: 'false' }, expected: ['disabled', 'disabled', 'disabled_opt_in', null] },
    { env: { BROADCAST_MIRROR_ENABLED: 'false' }, expected: ['disabled', 'disabled', 'disabled_mirror', null] },
    { env: { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://PRIVATE_TOKEN_HOST.invalid/' }, expected: ['failed', 'oidc_endpoint', 'token_endpoint_invalid', null] },
    { env: { ACTIONS_ID_TOKEN_REQUEST_TOKEN: '' }, expected: ['failed', 'oidc_endpoint', 'request_token_unavailable', null] },
    { token: () => { throw new Error('PRIVATE_NETWORK_AND_TOKEN'); }, expected: ['failed', 'oidc_request', 'network_error', null] },
    { token: () => new Response('PRIVATE_OIDC_BODY', { status: 503 }), expected: ['failed', 'oidc_response', 'oidc_http', 503] },
    { token: () => new Response('PRIVATE_BAD_JSON'), expected: ['failed', 'oidc_response', 'oidc_response_invalid', 200] },
    { token: () => Response.json({ value: 'PRIVATE_INVALID_JWT' }), expected: ['failed', 'token_validation', 'token_invalid', 200] },
    { token: () => Response.json({ value: jwt(clock - 1000, { repository: 'PRIVATE_REPOSITORY' }) }), expected: ['failed', 'token_validation', 'token_expired', 200] },
    { receiver: () => { throw new Error('PRIVATE_POST_NETWORK_ERROR'); }, expected: ['failed', 'receiver_request', 'network_error', null] },
    { receiver: () => Response.json({ error: 'broadcast_monitor_auth_invalid', message: 'PRIVATE_BACKEND_MESSAGE' }, { status: 403 }), expected: ['failed', 'receiver_response', 'receiver_http', 403], receiverCode: 'broadcast_monitor_auth_invalid' },
    { receiver: () => Response.json({ error: 'PRIVATE_UNKNOWN_CODE' }, { status: 500 }), expected: ['failed', 'receiver_response', 'receiver_http', 500] },
    { receiver: () => new Response('<html>PRIVATE_CHALLENGE</html>'), expected: ['failed', 'receiver_response', 'receiver_response_invalid', 200] },
    { receiver: () => Response.json({ accepted: false, privateField: 'PRIVATE_IGNORED' }), expected: ['delivered', 'receiver_response', null, 200], accepted: false },
  ];
  for (const scenario of cases) {
    const monitor = createBroadcastMonitor({ env: envFor(scenario.env), now: () => clock, fetchImpl: async url => new URL(url).hostname === 'vstoken.actions.githubusercontent.com'
      ? scenario.token ? scenario.token() : Response.json({ value: jwt(clock + 300_000) })
      : scenario.receiver ? scenario.receiver() : Response.json({ accepted: true }) });
    const result = await monitor.start({ heartbeat: false });
    monitor.close();
    assertPublicDelivery(result);
    assert.deepEqual([result.status, result.stage, result.code, result.httpStatus], scenario.expected);
    assert.equal(result.receiverCode, scenario.receiverCode || null);
    if (scenario.accepted !== undefined) assert.equal(result.receiverAccepted, scenario.accepted);
  }
});

test('claim diagnostics expose only fixed pin-match booleans and bounded token lifetime while receiver still verifies identity', async () => {
  const monitor = createBroadcastMonitor({ env: envFor(), now: () => clock, fetchImpl: async url => new URL(url).hostname === 'vstoken.actions.githubusercontent.com'
    ? Response.json({ value: jwt(clock + 300_000, { repository: 'PRIVATE_OTHER_REPO', unknownClaim: 'PRIVATE_CLAIM_VALUE' }) })
    : Response.json({ error: 'broadcast_monitor_auth_invalid' }, { status: 403 }) });
  const result = await monitor.start({ heartbeat: false });
  monitor.close();
  assertPublicDelivery(result);
  assert.equal(result.tokenClaimMatches.repository, false);
  assert.equal(result.tokenClaimMatches.workflow, true);
  assert.equal(result.tokenClaimMatches.runId, true);
  assert.equal(result.tokenTtlSeconds, 300);
  assert.equal(result.tokenLifetimeSeconds, 300);
  assert.equal(result.oidcRequestUrlPresent, true);
  assert.equal(result.oidcRequestTokenPresent, true);
  assert.equal(result.status, 'failed');
  result.tokenClaimMatches.workflow = false;
  assert.equal(monitor.delivery().tokenClaimMatches.workflow, true, 'Returned diagnostic objects cannot mutate publisher state');
});

test('receiver diagnostics expose only content-type category and exact Cloudflare challenge flag', async () => {
  for (const sample of [
    { headers: { 'Content-Type': 'Application/Json; charset=UTF-8' }, type: 'json', challenge: false },
    { headers: { 'Content-Type': 'text/html; charset=UTF-8', 'cf-mitigated': 'challenge' }, type: 'html', challenge: true },
    { headers: { 'Content-Type': 'application/xhtml+xml' }, type: 'html', challenge: false },
    { headers: { 'Content-Type': 'application/problem+json' }, type: 'json', challenge: false },
    { headers: { 'Content-Type': 'PRIVATE_CONTENT_TYPE', 'cf-mitigated': 'PRIVATE_HEADER' }, type: 'other', challenge: false },
  ]) {
    const monitor = createBroadcastMonitor({ env: envFor(), now: () => clock, fetchImpl: async url => new URL(url).hostname === 'vstoken.actions.githubusercontent.com'
      ? Response.json({ value: jwt(clock + 300_000) }) : new Response('PRIVATE_BODY', { status: 403, headers: sample.headers }) });
    const delivery = await monitor.start({ heartbeat: false });
    monitor.close();
    assertPublicDelivery(delivery);
    assert.equal(delivery.receiverContentType, sample.type);
    assert.equal(delivery.receiverChallenge, sample.challenge);
    assert.equal(delivery.receiverCode, null);
    assert.equal(delivery.code, 'receiver_http');
  }
});

test('snapshot and network deadlines report fixed diagnostic stages while monitoring remains isolated', async () => {
  let current = clock, requests = 0;
  const invalid = createBroadcastMonitor({ env: envFor(), now: () => current, fetchImpl: async () => { requests++; } });
  current -= 1000;
  const schema = await invalid.start({ heartbeat: false });
  invalid.close();
  assertPublicDelivery(schema);
  assert.deepEqual([schema.status, schema.stage, schema.code], ['failed', 'snapshot', 'snapshot_invalid']);
  assert.equal(requests, 0);
  const timeout = createBroadcastMonitor({ env: envFor(), now: () => clock, requestTimeoutMs: 5, flushTimeoutMs: 20, fetchImpl: async () => new Promise(() => {}) });
  const timed = await timeout.start({ heartbeat: false });
  timeout.close();
  assertPublicDelivery(timed);
  assert.deepEqual([timed.status, timed.stage, timed.code], ['failed', 'oidc_request', 'request_timeout']);
});

test('setup and finalizer CLI print only the allowlisted diagnostic envelope when disabled', () => {
  for (const command of ['start', 'finalize']) {
    const output = execFileSync(process.execPath, [new URL('../../../scripts/broadcast/monitor.mjs', import.meta.url).pathname, command], {
      encoding: 'utf8', env: envFor({ GITHUB_REPOSITORY: 'PRIVATE_REPOSITORY', PRIVATE_FTP_PASSWORD: 'PRIVATE_PASSWORD' }),
    });
    const lines = output.trim().split('\n');
    assert.equal(lines.length, 1);
    const envelope = JSON.parse(lines[0]);
    assert.deepEqual(Object.keys(envelope), ['broadcastMonitorDelivery']);
    const { event, ...summary } = envelope.broadcastMonitorDelivery;
    assert.equal(event, command === 'start' ? 'setup' : 'finalize');
    assertPublicDelivery(summary);
    assert.equal(summary.code, 'disabled_repository');
  }
});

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

test('cooperative budget yield replaces queued work with waiting rows while preserving verified work and the last scan', async () => {
  let currentTime = clock;
  const received = receiver(() => currentTime);
  const monitor = createBroadcastMonitor({ env: envFor(), ...received, now: () => currentTime });
  const completed = operation(1), remaining = operation(2);
  await monitor.start({ heartbeat: false });
  await monitor.observe({ kind: 'plan', phase: 'planning', plan: { operations: [completed, remaining], conflicts: [], deferred: [] } });
  await monitor.observe({ kind: 'operation-start', phase: 'copy', operation: completed });
  await monitor.observe({ kind: 'operation-verified', phase: 'copy', operation: completed });
  await monitor.flush();
  const scannedAt = received.posts.at(-1).scanAt;
  assert.equal(received.posts.at(-1).counts.queued, 1);

  currentTime += 60_000;
  await monitor.observe({ kind: 'plan', phase: 'journal', scanned: false,
    plan: { operations: [], conflicts: [], deferred: [{ ...remaining, reason: 'run_budget' }] } });
  await monitor.finish({ status: 'deferred-run-budget', checkpointRevision: 12 });
  const last = received.posts.at(-1);
  assert.equal(last.status, 'complete');
  assert.equal(last.error, null);
  assert.equal(last.phase, 'complete');
  assert.equal(last.checkpointRevision, 12);
  assert.equal(last.scanAt, scannedAt);
  assert.deepEqual(last.counts, { total: 2, queued: 0, running: 0, verified: 1, failed: 0, blocked: 0, waiting: 1 });
  assert.equal(last.items.find(item => item.path === completed.path).status, 'verified');
  const waiting = last.items.find(item => item.path === remaining.path);
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.reason, 'run_budget');
});

test('the first unavailable source remains waiting or blocked after inventory failure without inventing a scan or losing verified work', async () => {
  for (const status of ['waiting', 'blocked']) {
    const received = receiver();
    const monitor = createBroadcastMonitor({ env: envFor(), ...received, now: () => clock });
    await monitor.start();
    await monitor.observe({ kind: 'operation-verified', phase: 'copy', operation: operation(1) });
    await monitor.observe({ kind: 'source-unavailable', phase: 'inventory', operation: {
      path: 'Music/PRIVATE_WAITING_RECORDING.mp3', size: 123, side: 'ftp', sourceSide: null, raw: 'PRIVATE_RAW_METADATA',
    }, status, reason: status === 'waiting' ? 'waiting_for_stability' : 'PRIVATE_UNKNOWN_REASON' });
    await monitor.observe({ kind: 'failure', phase: 'inventory' });
    const delivery = await monitor.finish({ status: 'failed' }, new Error('mirror_source_not_stable_or_oversized'));
    const last = received.posts.at(-1);
    assert.equal(last.status, 'failed');
    assert.equal(last.scanAt, null);
    assert.equal(last.counts.total, 2);
    assert.equal(last.counts.verified, 1);
    assert.equal(last.counts[status], 1);
    assert.equal(last.counts.failed, 0, 'A guarded source is not a failed physical transfer');
    const item = last.items.find(item => item.type === status);
    assert.equal(item.path, 'Music/PRIVATE_WAITING_RECORDING.mp3');
    assert.equal(item.side, 'ftp');
    assert.equal(item.sourceSide, null);
    assert.equal(item.reason, status === 'waiting' ? 'waiting_for_stability' : 'unknown');
    assert.equal(JSON.stringify(last).includes('PRIVATE_RAW_METADATA'), false);
    assert.equal(JSON.stringify(last).includes('PRIVATE_UNKNOWN_REASON'), false);
    assertPublicDelivery(delivery);
  }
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
