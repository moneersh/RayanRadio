#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import { lstat, readFile, writeFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BROADCAST_MONITOR_ENDPOINT, BROADCAST_REPOSITORY, BROADCAST_REPOSITORY_ID, BROADCAST_WORKFLOW_REF, PHASES, FAILURE_CLASSES, isSafeBroadcastPath as safePath, validateBroadcastSnapshot } from '../../shared/broadcast-monitor.mjs';

const TERMINAL = new Set(['complete', 'failed', 'conflicts']);
const TYPES = new Set(['copy', 'move', 'remove', 'mkdir', 'rmdir']);
const SIDES = new Set(['drive', 'ftp']);
// GitHub supplies regional token URLs. Pin its controlled Actions domain,
// never an arbitrary host, URL override or redirect target.
const TOKEN_HOST_SUFFIX = '.actions.githubusercontent.com';
const RECEIVER_USER_AGENT = 'RayanFM-BroadcastSync/1.0 (+https://github.com/moneersh/RayanRadio)';
const MAX_BODY = 128 * 1024;
const CLAIM_NAMES = ['issuer', 'audience', 'repository', 'repositoryId', 'workflow', 'ref', 'event', 'runner', 'runId', 'attempt'];
const RECEIVER_CODES = new Set(['broadcast_monitor_auth_required', 'broadcast_monitor_auth_invalid', 'broadcast_monitor_invalid_snapshot', 'broadcast_monitor_run_mismatch', 'broadcast_monitor_storage_unavailable', 'broadcast_monitor_sequence_conflict', 'cms_storage_not_configured']);
const emptyDelivery = (enabled, code = null) => ({ enabled, status: enabled ? 'pending' : 'disabled', stage: enabled ? 'idle' : 'disabled', code, httpStatus: null,
  attemptedSnapshots: 0, deliveredSnapshots: 0, lastSequence: null, receiverAccepted: null, receiverCode: null, receiverContentType: null, receiverChallenge: null, cacheStatus: 'disabled', oidcRequestUrlPresent: null, oidcRequestTokenPresent: null, tokenTtlSeconds: null, tokenLifetimeSeconds: null,
  tokenClaimMatches: Object.fromEntries(CLAIM_NAMES.map(name => [name, null])) });
const disabledMonitor = code => {
  const delivery = () => emptyDelivery(false, code);
  return { start: async () => delivery(), observe: async () => {}, finish: async () => delivery(), finalizeJob: async () => delivery(), close: () => {}, flush: async () => delivery(), delivery };
};
const integer = value => Number.isSafeInteger(value) && value >= 0;
const iso = value => new Date(value).toISOString();
const idFor = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const reasonFor = value => /conflict|simultaneous|ambiguous|delete_vs|rename_identity|case_only/.test(value || '') ? 'conflict'
  : /stable|stability/.test(value || '') ? 'waiting_for_stability'
    : /budget/.test(value || '') ? 'run_budget' : /not_eligible|unsupported/.test(value || '') ? 'unsupported_file'
      : /source.*changed/.test(value || '') ? 'source_changed' : /destination.*changed/.test(value || '') ? 'destination_changed' : 'unknown';

function disabledReason(env) {
  if (env.BROADCAST_MONITOR_ENABLED !== 'true') return 'disabled_opt_in';
  if (env.BROADCAST_MIRROR_ENABLED !== 'true') return 'disabled_mirror';
  if (env.GITHUB_REPOSITORY !== BROADCAST_REPOSITORY) return 'disabled_repository';
  if (env.GITHUB_REF !== 'refs/heads/main') return 'disabled_ref';
  if (!['schedule', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)) return 'disabled_event';
  if (!/^\d{1,20}$/.test(env.GITHUB_RUN_ID || '')) return 'disabled_run';
  if (!/^[1-9]\d{0,3}$/.test(env.GITHUB_RUN_ATTEMPT || '') || Number(env.GITHUB_RUN_ATTEMPT) > 1000) return 'disabled_attempt';
  const mode = env.GITHUB_EVENT_NAME === 'schedule' ? env.BROADCAST_SYNC_APPLY_ENABLED === 'true' ? 'apply' : 'dry-run' : env.BROADCAST_REQUESTED_MODE || 'dry-run';
  return ['apply', 'dry-run', 'initialize', 'verify-mirror'].includes(mode) ? null : 'disabled_mode';
}
function identity(env) {
  if (disabledReason(env)) return null;
  const mode = env.GITHUB_EVENT_NAME === 'schedule' ? env.BROADCAST_SYNC_APPLY_ENABLED === 'true' ? 'apply' : 'dry-run' : env.BROADCAST_REQUESTED_MODE || 'dry-run';
  return { runId: env.GITHUB_RUN_ID, attempt: Number(env.GITHUB_RUN_ATTEMPT), mode };
}

export function monitorCachePath(env) {
  const run = identity(env);
  return run && path.isAbsolute(env.RUNNER_TEMP || '') ? path.join(env.RUNNER_TEMP, `rayan-broadcast-monitor-${run.runId}-${run.attempt}.json`) : null;
}

export function githubTokenRequestUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !url.hostname.endsWith(TOKEN_HOST_SUFFIX) || url.port || url.username || url.password || url.hash) throw new Error('monitor_token_endpoint_invalid');
  url.searchParams.set('audience', BROADCAST_MONITOR_ENDPOINT);
  return url;
}

async function boundedJson(response, limit, signal) {
  if (!response.ok || Number(response.headers.get('content-length')) > limit) throw new Error('monitor_response_invalid');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('monitor_response_invalid');
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      if (signal.aborted) throw new Error('monitor_timeout');
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) throw new Error('monitor_response_invalid');
      chunks.push(Buffer.from(part.value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally { await reader.cancel().catch(() => {}); }
}

/** Monitoring owns no transfer credentials and never writes to the media libraries. */
export function createBroadcastMonitor({ env = process.env, fetchImpl = globalThis.fetch, now = () => Date.now(), requestTimeoutMs = 8000, flushTimeoutMs = 10000, heartbeatMs = 20_000, setIntervalFn = setInterval, clearIntervalFn = clearInterval } = {}) {
  const run = identity(env);
  if (!run || typeof fetchImpl !== 'function') return disabledMonitor(disabledReason(env) || 'fetch_unavailable');
  const cache = monitorCachePath(env);
  const diagnostic = emptyDelivery(true);
  diagnostic.cacheStatus = cache ? 'missing' : 'disabled';
  diagnostic.oidcRequestUrlPresent = typeof env.ACTIONS_ID_TOKEN_REQUEST_URL === 'string' && env.ACTIONS_ID_TOKEN_REQUEST_URL.length > 0;
  diagnostic.oidcRequestTokenPresent = typeof env.ACTIONS_ID_TOKEN_REQUEST_TOKEN === 'string' && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN.length > 0;
  // Every value below is constructed locally from a fixed enum, number or boolean.
  // Neither exceptions nor provider-controlled strings enter the public report.
  const delivery = () => ({ ...diagnostic, tokenClaimMatches: { ...diagnostic.tokenClaimMatches } });
  let state = { version: 1, serviceId: 332, ...run, sequence: 0, status: 'starting', phase: 'setup', startedAt: iso(now()), updatedAt: iso(now()), finishedAt: null,
    scanAt: null, checkpointRevision: null, counts: { total: 0, queued: 0, running: 0, verified: 0, failed: 0, blocked: 0, waiting: 0 }, items: [], truncated: false, error: null, storage: { usedBytes: null, warning: null } };
  let records = new Map(), pending = null, draining = null, heartbeat = null, stopped = false, token = null, tokenUntil = 0, activeController = null;
  let currentId = null, restored = false;

  const restore = async () => {
    if (restored) return;
    restored = true;
    if (!cache) return;
    try {
      const info = await lstat(cache);
      if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_BODY || (info.mode & 0o077) !== 0 || typeof process.getuid === 'function' && info.uid !== process.getuid()) { diagnostic.cacheStatus = 'invalid'; return; }
      const previous = validateBroadcastSnapshot(JSON.parse(await readFile(cache, 'utf8')));
      if (previous.runId === run.runId && previous.attempt === run.attempt && previous.mode === run.mode) { state = previous; diagnostic.cacheStatus = 'restored'; }
      else diagnostic.cacheStatus = 'invalid';
      // Cache restores totals even when details were truncated. Engine plan events
      // replace these rows; the always finalizer preserves the snapshot verbatim.
      records = new Map(state.items.map(item => [item.id, { status: item.status, item }]));
    } catch (error) { diagnostic.cacheStatus = error?.code === 'ENOENT' ? 'missing' : 'invalid'; }
  };
  const persist = async snapshot => {
    if (!cache) return;
    const temporary = `${cache}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(snapshot), { mode: 0o600, flag: 'wx' });
      await rename(temporary, cache);
      diagnostic.cacheStatus = 'written';
    } finally { await rm(temporary, { force: true }).catch(() => {}); }
  };
  const transmit = async snapshot => {
    const controller = new AbortController();
    activeController = controller;
    let timer, stage = 'oidc_endpoint', code = null, httpStatus = null, timedOut = false;
    diagnostic.attemptedSnapshots++;
    diagnostic.lastSequence = snapshot.sequence;
    Object.assign(diagnostic, { status: 'pending', stage, code: null, httpStatus: null, receiverAccepted: null, receiverCode: null, receiverContentType: null, receiverChallenge: null });
    const reject = value => { code = value; throw new Error('monitor_delivery_failed'); };
    const operation = async () => {
      if (!token || now() >= tokenUntil) {
        let url;
        try { url = githubTokenRequestUrl(env.ACTIONS_ID_TOKEN_REQUEST_URL); }
        catch { reject('token_endpoint_invalid'); }
        const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
        if (typeof requestToken !== 'string' || !requestToken || requestToken.length > 32768 || /[\r\n]/.test(requestToken)) reject('request_token_unavailable');
        stage = 'oidc_request';
        const response = await fetchImpl(url.href, { method: 'GET', redirect: 'error', signal: controller.signal, headers: { Authorization: `Bearer ${requestToken}`, Accept: 'application/json' } });
        if (controller.signal.aborted) return;
        httpStatus = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599 ? response.status : null;
        stage = 'oidc_response';
        if (!response.ok) { await response.body?.cancel().catch(() => {}); reject('oidc_http'); }
        let result;
        try { result = await boundedJson(response, 32768, controller.signal); }
        catch { reject('oidc_response_invalid'); }
        if (controller.signal.aborted) return;
        stage = 'token_validation';
        if (!result || typeof result.value !== 'string' || result.value.length > 16384 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(result.value)) reject('token_invalid');
        let claims;
        try { claims = JSON.parse(Buffer.from(result.value.split('.')[1], 'base64url').toString('utf8')); }
        catch { reject('token_invalid'); }
        if (!claims || typeof claims !== 'object' || Array.isArray(claims)) reject('token_invalid');
        const boundedSeconds = value => Number.isFinite(value) ? Math.max(0, Math.min(86400, Math.floor(value))) : null;
        diagnostic.tokenTtlSeconds = boundedSeconds(claims.exp - now() / 1000);
        diagnostic.tokenLifetimeSeconds = boundedSeconds(claims.exp - claims.iat);
        diagnostic.tokenClaimMatches = { issuer: claims.iss === 'https://token.actions.githubusercontent.com', audience: claims.aud === BROADCAST_MONITOR_ENDPOINT,
          repository: claims.repository === BROADCAST_REPOSITORY, repositoryId: claims.repository_id === BROADCAST_REPOSITORY_ID,
          workflow: claims.workflow_ref === BROADCAST_WORKFLOW_REF, ref: claims.ref === 'refs/heads/main', event: claims.event_name === env.GITHUB_EVENT_NAME,
          runner: claims.runner_environment === 'github-hosted', runId: claims.run_id === run.runId, attempt: claims.run_attempt === String(run.attempt) };
        if (!Number.isSafeInteger(claims.exp) || claims.exp * 1000 <= now() + 60_000) reject('token_expired');
        token = result.value;
        tokenUntil = Math.min(claims.exp * 1000 - 60_000, now() + 9 * 60_000);
      }
      if (controller.signal.aborted) return;
      stage = 'receiver_request'; httpStatus = null;
      const response = await fetchImpl(BROADCAST_MONITOR_ENDPOINT, { method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': RECEIVER_USER_AGENT }, body: JSON.stringify(snapshot) });
      if (controller.signal.aborted) return;
      stage = 'receiver_response'; httpStatus = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599 ? response.status : null;
      const contentType = (response.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
      diagnostic.receiverContentType = contentType === 'application/json' || contentType.endsWith('+json') ? 'json'
        : ['text/html', 'application/xhtml+xml'].includes(contentType) ? 'html' : 'other';
      diagnostic.receiverChallenge = response.headers.get('cf-mitigated') === 'challenge';
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) { token = null; tokenUntil = 0; }
        // Only a recognized machine error code may leave the response parser.
        try { const body = await boundedJson({ ok: true, headers: response.headers, body: response.body }, 4096, controller.signal); if (RECEIVER_CODES.has(body?.error)) diagnostic.receiverCode = body.error; }
        catch { /* Raw receiver bodies are never logged or retained. */ }
        reject('receiver_http');
      }
      let acknowledgment;
      try { acknowledgment = await boundedJson(response, 4096, controller.signal); }
      catch { reject('receiver_response_invalid'); }
      if (controller.signal.aborted) return;
      if (!acknowledgment || typeof acknowledgment.accepted !== 'boolean') reject('receiver_response_invalid');
      diagnostic.receiverAccepted = acknowledgment.accepted;
      diagnostic.deliveredSnapshots++;
      Object.assign(diagnostic, { status: 'delivered', stage, code: null, httpStatus });
    };
    try {
      await Promise.race([operation(), new Promise((_, fail) => { timer = setTimeout(() => { timedOut = true; controller.abort(); fail(new Error('monitor_timeout')); }, requestTimeoutMs); })]);
    } catch { if (!stopped) Object.assign(diagnostic, { status: 'failed', stage, code: timedOut ? 'request_timeout' : code || 'network_error', httpStatus }); }
    finally { clearTimeout(timer); if (activeController === controller) activeController = null; }
  };
  const drain = () => {
    if (draining || stopped) return;
    draining = (async () => {
      while (pending && !stopped) {
        const snapshot = pending;
        pending = null;
        await persist(snapshot).catch(() => { diagnostic.cacheStatus = 'failed'; });
        if (!stopped) await transmit(snapshot);
      }
    })().catch(() => {}).finally(() => { draining = null; if (pending && !stopped) drain(); });
  };
  const publish = () => {
    if (stopped) return;
    try {
      state.updatedAt = iso(now());
      state.sequence++;
      const snapshot = validateBroadcastSnapshot(state);
      // Path bounds are characters; Unicode names can use several UTF-8 bytes.
      // Keep truthful full counts even when fewer than 100 detail rows fit.
      while (Buffer.byteLength(JSON.stringify(snapshot)) > MAX_BODY && snapshot.items.length) snapshot.items.pop();
      snapshot.truncated = snapshot.items.length < snapshot.counts.total;
      pending = snapshot; // A slow receiver retains one latest snapshot, never an unbounded queue.
      drain();
    } catch { Object.assign(diagnostic, { status: 'failed', stage: 'snapshot', code: 'snapshot_invalid', httpStatus: null, lastSequence: state.sequence }); }
  };
  const refreshCounts = () => {
    const counts = { total: 0, queued: 0, running: 0, verified: 0, failed: 0, blocked: 0, waiting: 0 };
    const order = ['running', 'failed', 'blocked', 'queued', 'waiting', 'verified'];
    const buckets = Object.fromEntries(order.map(status => [status, []]));
    for (const record of records.values()) {
      counts.total++; counts[record.status]++;
      if (record.item && buckets[record.status].length < 100) buckets[record.status].push({ ...record.item, status: record.status });
    }
    const items = order.flatMap(status => buckets[status]).slice(0, 100);
    state.counts = counts;
    state.items = items;
    state.truncated = counts.total > items.length;
  };
  const entry = (operation, status = 'queued', reason = null) => {
    const type = status === 'blocked' || status === 'waiting' ? status : operation?.type;
    if (!TYPES.has(type) && !['blocked', 'waiting'].includes(type)) return null;
    const side = SIDES.has(operation?.side) ? operation.side : ['blocked', 'waiting'].includes(type) ? 'both' : null;
    if (!side) return null;
    const sourceSide = ['drive', 'ftp', 'approved'].includes(operation?.sourceSide) ? operation.sourceSide : null;
    const id = idFor([type, side, operation?.path, operation?.from || null, sourceSide, reason]);
    const item = safePath(operation?.path) && (operation?.from == null || safePath(operation.from))
      ? { id, path: operation.path, from: operation.from || null, type, side, sourceSide, status, bytes: integer(operation.size) ? operation.size : null, reason } : null;
    return { id, status, item };
  };
  const metadata = event => {
    if (PHASES.includes(event.phase)) state.phase = event.phase;
    if (integer(event.checkpointRevision) && event.checkpointRevision >= 1) state.checkpointRevision = event.checkpointRevision;
    if (integer(event.usedBytes)) state.storage.usedBytes = event.usedBytes;
    if (typeof event.storageWarning === 'boolean') state.storage.warning = event.storageWarning;
  };
  const observe = async event => {
    try {
      if (stopped || TERMINAL.has(state.status) || !event || typeof event !== 'object') return;
      state.status = 'running';
      metadata(event);
      if (event.kind === 'plan') {
        const next = new Map([...records].filter(([, record]) => ['verified', 'failed', 'running'].includes(record.status)));
        const add = record => { if (record && !next.has(record.id)) next.set(record.id, record); };
        for (const operation of event.plan?.operations || []) add(entry(operation));
        for (const operation of event.plan?.conflicts || []) add(entry(operation, 'blocked', 'conflict'));
        for (const operation of event.plan?.deferred || []) add(entry(operation, 'waiting', reasonFor(operation.reason)));
        if (next.size > 500_000) return;
        records = next;
        if (event.scanned !== false) state.scanAt = iso(now());
      } else if (event.kind === 'source-unavailable' && ['waiting', 'blocked'].includes(event.status)) {
        const record = entry(event.operation, event.status, event.status === 'waiting' && event.reason === 'waiting_for_stability' ? 'waiting_for_stability' : 'unknown');
        if (record) records.set(record.id, record);
        // This guard interrupts inventory validation; it is not a completed scan.
      } else if (event.kind === 'operation-start' || event.kind === 'operation-verified') {
        const record = entry(event.operation, event.kind === 'operation-start' ? 'running' : 'verified');
        if (record) { records.set(record.id, record); currentId = record.status === 'running' ? record.id : null; }
      } else if (event.kind === 'failure') {
        if (currentId && records.has(currentId)) {
          const record = records.get(currentId);
          record.status = 'failed';
          if (record.item) record.item.reason = 'unknown';
        }
        currentId = null;
      }
      refreshCounts();
      publish();
    } catch { /* Observer promises always settle successfully. */ }
  };
  const close = () => { stopped = true; if (heartbeat) clearIntervalFn(heartbeat); heartbeat = null; activeController?.abort(); };
  const flush = async () => {
    let timer;
    try { await Promise.race([(async () => { while (draining) await draining; })(), new Promise(resolve => { timer = setTimeout(() => { Object.assign(diagnostic, { status: 'failed', stage: 'flush', code: 'flush_timeout' }); resolve(); }, flushTimeoutMs); })]); }
    finally { clearTimeout(timer); }
    return delivery();
  };
  const start = async ({ heartbeat: keepAlive = true } = {}) => {
    await restore();
    if (TERMINAL.has(state.status)) return delivery();
    publish();
    if (keepAlive && !heartbeat) {
      heartbeat = setIntervalFn(() => { if (!TERMINAL.has(state.status)) publish(); }, heartbeatMs);
      heartbeat?.unref?.();
    }
    return flush();
  };
  const finish = async (report, failure) => {
    try {
      if (TERMINAL.has(state.status)) return delivery();
      const mirror = report?.mirrorSync || report;
      metadata(mirror || {});
      state.status = failure ? mirror?.status === 'conflicts' ? 'conflicts' : 'failed' : mirror?.status === 'conflicts' ? 'conflicts' : 'complete';
      if (failure || state.status === 'conflicts') state.error = { code: state.status === 'conflicts' ? 'conflicts' : state.phase === 'setup' ? 'setup_failed' : 'sync_failed', phase: state.phase, class: FAILURE_CLASSES.includes(mirror?.failureClass) ? mirror.failureClass : 'unknown' };
      state.finishedAt = iso(now());
      if (!failure && state.status === 'complete') state.phase = 'complete';
      refreshCounts();
      publish();
      await flush();
    } catch { /* Never turn reporting failure into a failed media run. */ }
    finally { close(); }
    return delivery();
  };
  const finalizeJob = async jobStatus => {
    try {
      await restore();
      if (TERMINAL.has(state.status)) {
        // The engine cached this before sending. Retry an identical terminal
        // snapshot if the receiver was unavailable; never rewrite its outcome.
        pending = validateBroadcastSnapshot(state);
        drain();
        await flush();
        return delivery();
      }
      state.status = 'failed';
      state.finishedAt = iso(now());
      state.error = { code: jobStatus === 'cancelled' ? 'cancelled' : 'job_failed', phase: state.phase, class: 'unknown' };
      // Keep all cached counts and details. A setup/job failure is not a zero queue.
      publish();
      await flush();
    } catch { /* Job cleanup must remain available without the receiver. */ }
    finally { close(); }
    return delivery();
  };
  return { start, observe, finish, finalizeJob, close, flush, delivery };
}

async function main() {
  const command = process.argv[2];
  if (command === 'clean') { const cache = monitorCachePath(process.env); if (cache) await rm(cache, { force: true }); return; }
  const monitor = createBroadcastMonitor();
  if (command === 'start') { const delivery = await monitor.start({ heartbeat: false }); monitor.close(); console.log(JSON.stringify({ broadcastMonitorDelivery: { event: 'setup', ...delivery } })); }
  else if (command === 'finalize') { const delivery = await monitor.finalizeJob(process.env.BROADCAST_MONITOR_JOB_STATUS); console.log(JSON.stringify({ broadcastMonitorDelivery: { event: 'finalize', ...delivery } })); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch(() => { console.log(JSON.stringify({ broadcastMonitorDelivery: { event: 'internal', ...emptyDelivery(true), status: 'failed', stage: 'idle', code: 'monitor_internal' } })); });
