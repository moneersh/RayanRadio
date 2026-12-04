import { createRemoteJWKSet, jwtVerify } from 'jose';
import { CmsError } from './errors.mjs';
import { BROADCAST_MONITOR_ENDPOINT, BROADCAST_REPOSITORY, BROADCAST_REPOSITORY_ID, BROADCAST_WORKFLOW_REF,
  isBroadcastRunId, validateBroadcastSnapshot } from '../../shared/broadcast-monitor.mjs';

const { URL } = globalThis;
const issuer = 'https://token.actions.githubusercontent.com';
const remoteKeys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks`), { timeoutDuration: 5000, cooldownDuration: 30000, cacheMaxAge: 3600000 });
const terminal = new Set(['complete', 'failed', 'conflicts']);
const order = 'length(run_id) DESC, run_id DESC, attempt DESC';
const columns = 'snapshot_json, received_at';
const retainedMs = 14 * 24 * 60 * 60 * 1000;

export function createBroadcastAuthenticator({ resolveKeys = remoteKeys, now = Date.now } = {}) {
  return async request => {
    const header = request.headers.get('Authorization');
    if (!header) throw new CmsError('broadcast_monitor_auth_required', 401);
    if (header.length > 16384 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(header)) throw new CmsError('broadcast_monitor_auth_invalid', 403);
    try {
      const { payload } = await jwtVerify(header.slice(7), resolveKeys, { algorithms: ['RS256'], issuer, audience: BROADCAST_MONITOR_ENDPOINT,
        clockTolerance: 5, currentDate: new Date(now()), maxTokenAge: '15 minutes',
        requiredClaims: ['sub', 'iat', 'nbf', 'exp', 'repository', 'repository_id', 'workflow_ref', 'ref', 'event_name', 'runner_environment', 'run_id', 'run_attempt'] });
      if (typeof payload.sub !== 'string' || !payload.sub || payload.iat > Math.floor(now() / 1000) + 5
        || payload.aud !== BROADCAST_MONITOR_ENDPOINT || payload.repository !== BROADCAST_REPOSITORY || payload.repository_id !== BROADCAST_REPOSITORY_ID
        || payload.workflow_ref !== BROADCAST_WORKFLOW_REF || payload.ref !== 'refs/heads/main'
        || !['schedule', 'workflow_dispatch'].includes(payload.event_name) || payload.runner_environment !== 'github-hosted'
        || !isBroadcastRunId(payload.run_id) || typeof payload.run_attempt !== 'string' || !/^[1-9]\d{0,3}$/.test(payload.run_attempt)
        || Number(payload.run_attempt) > 1000 || payload.exp - payload.iat > 900) throw new Error('invalid_claims');
      return { runId: payload.run_id, attempt: Number(payload.run_attempt) };
    } catch { throw new CmsError('broadcast_monitor_auth_invalid', 403); }
  };
}

function database(env) {
  if (!env?.CMS_DB?.prepare || !env.CMS_DB.batch) throw new CmsError('cms_storage_not_configured');
  return env.CMS_DB;
}
async function storage(operation) {
  try { return await operation(); }
  catch (error) { if (error instanceof CmsError) throw error; throw new CmsError('broadcast_monitor_storage_unavailable'); }
}
const summary = snapshot => {
  const { runId, attempt, mode, status, phase, startedAt, updatedAt, finishedAt, checkpointRevision, counts, error } = snapshot;
  return { runId, attempt, mode, status, phase, startedAt, updatedAt, finishedAt, checkpointRevision, counts, error };
};
const urlFor = runId => `https://github.com/${BROADCAST_REPOSITORY}/actions/runs/${runId}`;
function received(row) {
  if (!Number.isSafeInteger(row.received_at) || row.received_at < 0) throw new Error('invalid_receipt');
  return new Date(row.received_at).toISOString();
}
function full(row) {
  const value = validateBroadcastSnapshot(JSON.parse(row.snapshot_json));
  return { ...value, receivedAt: received(row), url: urlFor(value.runId) };
}
function history(row) {
  const value = JSON.parse(row.summary_json);
  // Revalidate the stored projection with the canonical validator, without reading old task lists.
  const snapshot = validateBroadcastSnapshot({ version: 1, serviceId: 332, sequence: 1, scanAt: null, items: [],
    truncated: value.counts?.total > 0, storage: { usedBytes: null, warning: null }, ...value });
  return { ...summary(snapshot), receivedAt: received(row), url: urlFor(snapshot.runId) };
}

export function parseBroadcastRunQuery(query) {
  if ([...query.keys()].length === 0) return null;
  if ([...query.keys()].some(key => !['runId', 'attempt'].includes(key)) || query.getAll('runId').length !== 1 || query.getAll('attempt').length !== 1
    || !isBroadcastRunId(query.get('runId')) || !/^[1-9]\d{0,3}$/.test(query.get('attempt')) || Number(query.get('attempt')) > 1000) {
    throw new CmsError('broadcast_monitor_invalid_query', 400);
  }
  return { runId: query.get('runId'), attempt: Number(query.get('attempt')) };
}

export function createBroadcastMonitor({ now = Date.now, authenticate = createBroadcastAuthenticator({ now }) } = {}) {
  const ingest = async (env, input, identity) => {
    let snapshot;
    try { snapshot = validateBroadcastSnapshot(input); }
    catch { throw new CmsError('broadcast_monitor_invalid_snapshot', 400); }
    if (Date.parse(snapshot.updatedAt) > now() + 5 * 60 * 1000) throw new CmsError('broadcast_monitor_invalid_snapshot', 400);
    if (!identity || snapshot.runId !== identity.runId || snapshot.attempt !== identity.attempt) throw new CmsError('broadcast_monitor_run_mismatch', 403);
    return storage(async () => {
      const db = database(env), at = now(), json = JSON.stringify(snapshot);
      const result = await db.batch([
        db.prepare(`INSERT INTO cms_broadcast_monitor_runs
          (run_id, attempt, sequence, mode, status, started_at, updated_at, snapshot_json, summary_json, received_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(run_id, attempt) DO UPDATE SET sequence=excluded.sequence, status=excluded.status,
          updated_at=excluded.updated_at, snapshot_json=excluded.snapshot_json, summary_json=excluded.summary_json, received_at=excluded.received_at
          WHERE excluded.sequence > cms_broadcast_monitor_runs.sequence
          AND cms_broadcast_monitor_runs.status NOT IN ('complete', 'failed', 'conflicts')
          AND excluded.mode=cms_broadcast_monitor_runs.mode AND excluded.started_at=cms_broadcast_monitor_runs.started_at
          AND excluded.updated_at >= cms_broadcast_monitor_runs.updated_at
          AND NOT (cms_broadcast_monitor_runs.status='running' AND excluded.status='starting')
          RETURNING sequence`).bind(snapshot.runId, snapshot.attempt, snapshot.sequence, snapshot.mode, snapshot.status,
          snapshot.startedAt, snapshot.updatedAt, json, JSON.stringify(summary(snapshot)), at),
        db.prepare('DELETE FROM cms_broadcast_monitor_runs WHERE received_at < ?').bind(at - retainedMs),
        db.prepare(`DELETE FROM cms_broadcast_monitor_runs WHERE (run_id, attempt) NOT IN
          (SELECT run_id, attempt FROM cms_broadcast_monitor_runs ORDER BY ${order} LIMIT 20)`),
      ]);
      if (!Array.isArray(result) || !Array.isArray(result[0]?.results)) throw new Error('invalid_storage_result');
      if (result[0].results.length) return { accepted: true };
      const existing = await db.prepare('SELECT snapshot_json FROM cms_broadcast_monitor_runs WHERE run_id=? AND attempt=?').bind(snapshot.runId, snapshot.attempt).first();
      if (!existing) return { accepted: false }; // A delayed old run can already have fallen outside retention.
      const saved = validateBroadcastSnapshot(JSON.parse(existing.snapshot_json));
      if (snapshot.sequence < saved.sequence || terminal.has(saved.status)) return { accepted: false };
      if (snapshot.sequence === saved.sequence && json === existing.snapshot_json) return { accepted: false };
      throw new CmsError('broadcast_monitor_sequence_conflict', 409);
    });
  };

  const read = (env, selected = null) => storage(async () => {
    if (selected !== null && (!isBroadcastRunId(selected.runId) || !Number.isSafeInteger(selected.attempt) || selected.attempt < 1 || selected.attempt > 1000)) throw new CmsError('broadcast_monitor_invalid_query', 400);
    const db = database(env), at = now();
    const result = await db.batch([
      db.prepare(`SELECT ${columns} FROM cms_broadcast_monitor_runs WHERE received_at >= ? ORDER BY ${order} LIMIT 1`).bind(at - retainedMs),
      db.prepare(`SELECT summary_json, received_at FROM cms_broadcast_monitor_runs WHERE received_at >= ? ORDER BY ${order} LIMIT 20`).bind(at - retainedMs),
      ...(selected === null ? [] : [db.prepare(`SELECT ${columns} FROM cms_broadcast_monitor_runs WHERE run_id=? AND attempt=? AND received_at >= ?`).bind(selected.runId, selected.attempt, at - retainedMs)]),
    ]);
    if (!Array.isArray(result) || result.some(value => !Array.isArray(value?.results))) throw new Error('invalid_storage_result');
    if (selected && !result[2].results.length) throw new CmsError('broadcast_monitor_run_not_found', 404);
    return { source: 'broadcast-sync', serviceId: 332, fetchedAt: new Date(at).toISOString(),
      schedule: { minutes: [7, 22, 37, 52], timeZone: 'UTC', requestedIntervalMinutes: 15 }, staleAfterSeconds: 120,
      latest: result[0].results[0] ? full(result[0].results[0]) : null,
      selected: selected === null ? null : full(result[2].results[0]), runs: result[1].results.map(history) };
  });
  return { authenticate, ingest, read };
}
