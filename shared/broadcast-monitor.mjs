/** The only metadata permitted to cross the private broadcast-monitor boundary. */
export const BROADCAST_MONITOR_ENDPOINT = 'https://rayan-fm-broadcast-monitor.rayanfm902.workers.dev/api/internal/broadcast-sync/report';
export const BROADCAST_REPOSITORY = 'moneersh/RayanRadio';
export const BROADCAST_REPOSITORY_ID = '1448766914';
export const BROADCAST_WORKFLOW_REF = `${BROADCAST_REPOSITORY}/.github/workflows/broadcast-sync.yml@refs/heads/main`;
export const MODES = Object.freeze(['apply', 'dry-run', 'initialize', 'verify-mirror']);
export const STATUSES = Object.freeze(['starting', 'running', 'complete', 'failed', 'conflicts']);
export const PHASES = Object.freeze(['setup', 'preflight', 'checkpoint', 'access', 'inventory', 'initialize', 'approved', 'planning', 'journal', 'backup', 'copy', 'move', 'remove', 'directory', 'commit', 'complete']);
export const ITEM_TYPES = Object.freeze(['copy', 'move', 'remove', 'mkdir', 'rmdir', 'blocked', 'waiting']);
export const ITEM_STATUSES = Object.freeze(['queued', 'running', 'verified', 'failed', 'blocked', 'waiting']);
export const REASON_CODES = Object.freeze(['conflict', 'waiting_for_stability', 'run_budget', 'unsupported_file', 'source_changed', 'destination_changed', 'verification_failed', 'access_denied', 'quota', 'unknown']);
export const FAILURE_CODES = Object.freeze(['setup_failed', 'sync_failed', 'job_failed', 'cancelled', 'conflicts', 'unknown']);
export const FAILURE_CLASSES = Object.freeze(['authentication', 'authorization', 'not_found', 'tls', 'timeout', 'connection', 'transfer_limit', 'quota', 'invalid_response', 'unknown']);

const fail = () => { throw new Error('broadcast_monitor_invalid_snapshot'); };
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function exact(value, keys) {
  if (!record(value) || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) fail();
}
const integer = (value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) => {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) fail();
  return value;
};
const member = (value, list) => { if (!list.includes(value)) fail(); return value; };
const nullable = (value, validator) => value === null ? null : validator(value);
export function isBroadcastRunId(value) { return typeof value === 'string' && /^\d{1,20}$/.test(value); }
function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) fail();
  return value;
}
export function isSafeBroadcastPath(value) {
  if (typeof value !== 'string' || !value.length || value.length > 512 || value.trim() !== value
    || /[\\:\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value) || /%[a-f0-9]{2}/i.test(value)) return false;
  return value.split('/').every(segment => segment.length && segment !== '.' && segment !== '..'
    && !segment.startsWith('.') && segment.trim() === segment
    && !/^(?:recovery|move-stage|rayan-sync|rayan-sync-control|tmp|temp)$/i.test(segment)
    && !/(?:\.tmp|\.part|\.partial|~)$/i.test(segment));
}
function path(value) { if (!isSafeBroadcastPath(value)) fail(); return value; }

export function validateBroadcastSnapshot(input) {
  exact(input, ['version', 'serviceId', 'runId', 'attempt', 'sequence', 'mode', 'status', 'phase', 'startedAt', 'updatedAt', 'finishedAt', 'scanAt', 'checkpointRevision', 'counts', 'items', 'truncated', 'error', 'storage']);
  if (input.version !== 1 || input.serviceId !== 332 || !isBroadcastRunId(input.runId)) fail();
  const startedAt = timestamp(input.startedAt), updatedAt = timestamp(input.updatedAt);
  const status = member(input.status, STATUSES), finishedAt = nullable(input.finishedAt, timestamp), scanAt = nullable(input.scanAt, timestamp);
  const terminal = ['complete', 'failed', 'conflicts'].includes(status);
  if (updatedAt < startedAt || terminal !== (finishedAt !== null) || finishedAt !== null && (finishedAt < startedAt || finishedAt > updatedAt)
    || scanAt !== null && scanAt > updatedAt) fail();
  exact(input.counts, ['total', ...ITEM_STATUSES]);
  const counts = Object.fromEntries(['total', ...ITEM_STATUSES].map(key => [key, integer(input.counts[key])]));
  if (ITEM_STATUSES.reduce((sum, key) => sum + counts[key], 0) !== counts.total) fail();
  if (!Array.isArray(input.items) || input.items.length > 100 || input.items.length > counts.total
    || typeof input.truncated !== 'boolean' || input.truncated !== (input.items.length < counts.total)) fail();
  const ids = new Set(), details = Object.fromEntries(ITEM_STATUSES.map(key => [key, 0]));
  const items = input.items.map(item => {
    exact(item, ['id', 'path', 'from', 'type', 'side', 'sourceSide', 'status', 'bytes', 'reason']);
    if (typeof item.id !== 'string' || !/^[a-f0-9]{16,64}$/.test(item.id) || ids.has(item.id)) fail();
    ids.add(item.id);
    const type = member(item.type, ITEM_TYPES), side = member(item.side, ['drive', 'ftp', 'both']);
    if (side === 'both' && !['blocked', 'waiting'].includes(type)) fail();
    const itemStatus = member(item.status, ITEM_STATUSES);
    details[itemStatus]++;
    return { id: item.id, path: path(item.path), from: nullable(item.from, path), type, side,
      sourceSide: nullable(item.sourceSide, value => member(value, ['drive', 'ftp', 'approved'])), status: itemStatus,
      bytes: nullable(item.bytes, integer), reason: nullable(item.reason, value => member(value, REASON_CODES)) };
  });
  if (ITEM_STATUSES.some(key => details[key] > counts[key] || !input.truncated && details[key] !== counts[key])) fail();
  let error = null;
  if (input.error !== null) {
    exact(input.error, ['code', 'phase', 'class']);
    error = { code: member(input.error.code, FAILURE_CODES), phase: member(input.error.phase, PHASES), class: member(input.error.class, FAILURE_CLASSES) };
  }
  exact(input.storage, ['usedBytes', 'warning']);
  if (input.storage.warning !== null && typeof input.storage.warning !== 'boolean') fail();
  return { version: 1, serviceId: 332, runId: input.runId, attempt: integer(input.attempt, 1, 1000), sequence: integer(input.sequence, 1),
    mode: member(input.mode, MODES), status, phase: member(input.phase, PHASES), startedAt, updatedAt, finishedAt, scanAt,
    checkpointRevision: nullable(input.checkpointRevision, value => integer(value, 1)), counts, items, truncated: input.truncated, error,
    storage: { usedBytes: nullable(input.storage.usedBytes, integer), warning: input.storage.warning } };
}
