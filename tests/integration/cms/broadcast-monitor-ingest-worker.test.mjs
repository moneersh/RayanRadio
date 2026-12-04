import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createBroadcastIngestWorker } from '../../../server/broadcast-monitor/worker.mjs';
import { createBroadcastAuthenticator, createBroadcastMonitor } from '../../../server/cms/broadcast-monitor.mjs';
import { BROADCAST_MONITOR_ENDPOINT, BROADCAST_REPOSITORY, BROADCAST_REPOSITORY_ID, BROADCAST_WORKFLOW_REF } from '../../../shared/broadcast-monitor.mjs';

const { Headers, Request, Response, URL, ReadableStream } = globalThis;
const at = Date.parse('2026-12-04T12:00:00.000Z'), timestamp = new Date(at).toISOString();
const path = '/api/internal/broadcast-sync/report';
const origin = new URL(BROADCAST_MONITOR_ENDPOINT).origin;
const pair = await generateKeyPair('RS256');
const keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'ingest-test', alg: 'RS256', use: 'sig' }] });
const authenticate = createBroadcastAuthenticator({ resolveKeys: keys, now: () => at });
const snapshot = changes => ({ version: 1, serviceId: 332, runId: '47292738443', attempt: 1, sequence: 1, mode: 'dry-run', status: 'starting', phase: 'setup',
  startedAt: timestamp, updatedAt: timestamp, finishedAt: null, scanAt: null, checkpointRevision: null,
  counts: { total: 0, queued: 0, running: 0, verified: 0, failed: 0, blocked: 0, waiting: 0 }, items: [], truncated: false, error: null,
  storage: { usedBytes: null, warning: null }, ...changes });
async function token(changes = {}) {
  return new SignJWT({ iss: 'https://token.actions.githubusercontent.com', aud: BROADCAST_MONITOR_ENDPOINT, sub: 'repo:approved-main-workflow',
    iat: at / 1000, nbf: at / 1000 - 5, exp: at / 1000 + 300, repository: BROADCAST_REPOSITORY, repository_id: BROADCAST_REPOSITORY_ID,
    workflow_ref: BROADCAST_WORKFLOW_REF, ref: 'refs/heads/main', event_name: 'workflow_dispatch', runner_environment: 'github-hosted', run_id: '47292738443', run_attempt: '1', ...changes })
    .setProtectedHeader({ alg: 'RS256', kid: 'ingest-test' }).sign(pair.privateKey);
}
function request({ route = path, bearer, body = JSON.stringify(snapshot()), headers = {}, method = 'POST' } = {}) {
  return new Request(origin + route, { method, ...(!['GET', 'HEAD'].includes(method) ? { body, ...(body instanceof ReadableStream ? { duplex: 'half' } : {}) } : {}),
    headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...headers } });
}
function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0011_broadcast_monitor.sql', import.meta.url), 'utf8'));
  const statement = (sql, values = []) => ({ bind: (...args) => statement(sql, args), async first() { return sqlite.prepare(sql).get(...values) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...values) }; } });
  const db = { prepare: sql => statement(sql), async batch(statements) {
    sqlite.exec('BEGIN');
    try { const rows = []; for (const item of statements) rows.push(await item.all()); sqlite.exec('COMMIT'); return rows; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  } };
  const monitor = createBroadcastMonitor({ now: () => at, authenticate });
  return { sqlite, env: { CMS_DB: db }, monitor, worker: createBroadcastIngestWorker({ monitor }) };
}

test('dedicated authenticated POST writes the shared CMS store, remains idempotent and never serves a public report', async () => {
  const context = fixture();
  try {
    const bearer = await token();
    const response = await context.worker.fetch(request({ bearer }), context.env);
    assert.equal(response.status, 200); assert.deepEqual(await response.json(), { accepted: true });
    assert.equal(response.headers.get('Cache-Control'), 'no-store'); assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    const saved = await context.monitor.read(context.env);
    assert.equal(saved.latest.runId, '47292738443'); assert.equal(saved.latest.receivedAt, timestamp);
    assert.deepEqual(await (await context.worker.fetch(request({ bearer }), context.env)).json(), { accepted: false });
    for (const route of ['/', '/api/admin/analytics/radio/transfers', '/api/radio/transfers', '/api/internal/broadcast-sync/report/extra']) {
      const result = await context.worker.fetch(request({ route, method: 'GET' }), context.env);
      assert.equal(result.status, 404); assert.deepEqual(await result.json(), { error: 'not_found' });
    }
    for (const method of ['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']) assert.equal((await context.worker.fetch(request({ method }), context.env)).status, 405);
  } finally { context.sqlite.close(); }
});

test('new endpoint audience and strict signed main-workflow claims are required before reading any private body or storage', async () => {
  const context = fixture();
  try {
    let bodyRead = false;
    const deniedBody = { url: BROADCAST_MONITOR_ENDPOINT, method: 'POST', headers: new Headers(), get body() { bodyRead = true; throw new Error('PRIVATE_BODY'); } };
    const denied = await context.worker.fetch(deniedBody, context.env);
    assert.equal(denied.status, 401); assert.deepEqual(await denied.json(), { error: 'broadcast_monitor_auth_required' }); assert.equal(bodyRead, false);
    for (const changes of [{ aud: 'https://admin.rayanfm.net/api/internal/broadcast-sync/report' }, { ref: 'refs/heads/feature' },
      { repository_id: '1' }, { event_name: 'pull_request' }, { workflow_ref: BROADCAST_WORKFLOW_REF.replace('broadcast-sync', 'untrusted') }]) {
      const response = await context.worker.fetch(request({ bearer: await token(changes), body: 'PRIVATE_INVALID_JSON' }), context.env);
      assert.equal(response.status, 403); assert.deepEqual(await response.json(), { error: 'broadcast_monitor_auth_invalid' });
    }
    const mismatch = await context.worker.fetch(request({ bearer: await token(), body: JSON.stringify(snapshot({ runId: '99' })) }), context.env);
    assert.equal(mismatch.status, 403); assert.deepEqual(await mismatch.json(), { error: 'broadcast_monitor_run_mismatch' });
    assert.equal(context.sqlite.prepare('SELECT count(*) AS n FROM cms_broadcast_monitor_runs').get().n, 0);
  } finally { context.sqlite.close(); }
});

test('byte, encoding, media, JSON and snapshot boundaries produce fixed errors and retain no rejected payload', async () => {
  const context = fixture();
  try {
    const bearer = await token();
    const cases = [
      [{ route: path + '?url=https://private.invalid' }, 400, 'invalid_query'],
      [{ headers: { 'Content-Encoding': 'gzip' } }, 415, 'content_encoding_not_supported'],
      [{ headers: { 'Content-Type': 'text/plain' } }, 415, 'json_required'],
      [{ headers: { 'Content-Length': '131073' } }, 413, 'request_too_large'],
      [{ headers: { 'Content-Length': 'invalid' } }, 413, 'request_too_large'],
      [{ body: '"' + 'ع'.repeat(65536) + '"' }, 413, 'request_too_large'],
      [{ body: 'PRIVATE_BAD_JSON' }, 400, 'invalid_json'],
      [{ body: new Uint8Array([0xff]) }, 400, 'invalid_json'],
      [{ body: null }, 400, 'request_body_required'],
      [{ body: JSON.stringify(snapshot({ password: 'PRIVATE_VALUE' })) }, 400, 'broadcast_monitor_invalid_snapshot'],
    ];
    for (const [options, status, error] of cases) {
      const response = await context.worker.fetch(request({ bearer, ...options }), context.env);
      assert.equal(response.status, status); assert.deepEqual(await response.json(), { error });
    }
    let cancelled = false;
    const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(128 * 1024)); controller.enqueue(new Uint8Array(1)); }, cancel() { cancelled = true; } });
    assert.equal((await context.worker.fetch(request({ bearer, body }), context.env)).status, 413); assert.equal(cancelled, true);
    assert.equal(context.sqlite.prepare('SELECT count(*) AS n FROM cms_broadcast_monitor_runs').get().n, 0);
  } finally { context.sqlite.close(); }
});

test('storage and unexpected failures never leak bodies, JWTs, stack traces, provider data or a fabricated success', async () => {
  const monitor = createBroadcastMonitor({ now: () => at, authenticate });
  const worker = createBroadcastIngestWorker({ monitor });
  const missing = await worker.fetch(request({ bearer: await token() }), {});
  assert.equal(missing.status, 503); assert.deepEqual(await missing.json(), { error: 'cms_storage_not_configured' });
  const unexpected = createBroadcastIngestWorker({ monitor: { authenticate() { throw new Error('PRIVATE_TOKEN_PROVIDER_ERROR'); } } });
  const response = await unexpected.fetch(request({ body: 'PRIVATE_BODY' }), {});
  assert.equal(response.status, 503); assert.deepEqual(await response.json(), { error: 'broadcast_monitor_unavailable' });
  assert.ok(response instanceof Response);
});

test('dedicated deployment is write-only, binds the existing database, and has no assets or public CMS routes', () => {
  const config = JSON.parse(readFileSync(new URL('../../../deployment/broadcast-monitor/wrangler.jsonc', import.meta.url), 'utf8'));
  assert.equal(config.name, 'rayan-fm-broadcast-monitor'); assert.equal(config.workers_dev, true); assert.equal(config.preview_urls, false);
  assert.equal(config.d1_databases[0].binding, 'CMS_DB'); assert.equal(config.d1_databases[0].database_id, 'c557e6d2-021b-4e74-8e2b-5a3b87411e3c');
  for (const property of ['assets', 'routes', 'triggers', 'vars', 'services']) assert.equal(Object.hasOwn(config, property), false);
  assert.equal(BROADCAST_MONITOR_ENDPOINT, 'https://rayan-fm-broadcast-monitor.rayanfm902.workers.dev/api/internal/broadcast-sync/report');
});
