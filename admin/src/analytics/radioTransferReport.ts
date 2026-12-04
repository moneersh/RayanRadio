import { ApiError } from '../api';

export const TRANSFER_STATUSES = ['queued', 'running', 'verified', 'failed', 'blocked', 'waiting'] as const;
const RUN_STATUSES = ['starting', 'running', 'complete', 'failed', 'conflicts'] as const;
const MODES = ['apply', 'dry-run', 'initialize', 'verify-mirror'] as const;
const PHASES = ['setup', 'preflight', 'checkpoint', 'access', 'inventory', 'initialize', 'approved', 'planning', 'journal', 'backup', 'copy', 'move', 'remove', 'directory', 'commit', 'complete'] as const;
const TYPES = ['copy', 'move', 'remove', 'mkdir', 'rmdir', 'blocked', 'waiting'] as const;
const REASONS = ['conflict', 'waiting_for_stability', 'run_budget', 'unsupported_file', 'source_changed', 'destination_changed', 'verification_failed', 'access_denied', 'quota', 'unknown'] as const;
const FAILURE_CODES = ['setup_failed', 'sync_failed', 'job_failed', 'cancelled', 'conflicts', 'unknown'] as const;
const FAILURE_CLASSES = ['authentication', 'authorization', 'not_found', 'tls', 'timeout', 'connection', 'transfer_limit', 'quota', 'invalid_response', 'unknown'] as const;

export type TransferStatus = typeof TRANSFER_STATUSES[number];
export interface RadioTransferCounts {
  total: number; queued: number; running: number; verified: number; failed: number; blocked: number; waiting: number;
}
export interface RadioTransferError {
  code: typeof FAILURE_CODES[number]; phase: typeof PHASES[number]; class: typeof FAILURE_CLASSES[number];
}
export interface RadioTransferItem {
  id: string; path: string; from: string | null; type: typeof TYPES[number];
  side: 'drive' | 'ftp' | 'both'; sourceSide: 'drive' | 'ftp' | 'approved' | null;
  status: TransferStatus; bytes: number | null; reason: typeof REASONS[number] | null;
}
export interface RadioTransferRun {
  runId: string; attempt: number; mode: typeof MODES[number]; status: typeof RUN_STATUSES[number]; phase: typeof PHASES[number];
  startedAt: string; updatedAt: string; finishedAt: string | null; receivedAt: string; url: string;
  checkpointRevision: number | null; counts: RadioTransferCounts; error: RadioTransferError | null;
}
export interface RadioTransferSnapshot extends RadioTransferRun {
  version: 1; serviceId: 332; sequence: number; scanAt: string | null; items: RadioTransferItem[]; truncated: boolean;
  storage: { usedBytes: number | null; warning: boolean | null };
}
export interface RadioTransferReport {
  source: 'broadcast-sync'; serviceId: 332; fetchedAt: string;
  schedule: { minutes: number[]; timeZone: 'UTC'; requestedIntervalMinutes: 15 };
  staleAfterSeconds: number; latest: RadioTransferSnapshot | null; selected: RadioTransferSnapshot | null; runs: RadioTransferRun[];
}

const invalid = (): never => { throw new ApiError(502, 'radio_transfer_invalid_response'); };
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value: unknown, minimum = 0): value is number => Number.isSafeInteger(value) && Number(value) >= minimum;
const member = <T extends string>(value: unknown, values: readonly T[]): value is T => typeof value === 'string' && values.includes(value as T);
const timestamp = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const nullableTimestamp = (value: unknown): value is string | null => value === null || timestamp(value);

function displayPath(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 512 || value !== value.trim() || value.includes('\\') || value.includes(':') || /%[a-f0-9]{2}/i.test(value)) return false;
  if (Array.from(value).some(character => { const code = character.codePointAt(0)!; return code < 32 || code >= 127 && code <= 159 || code >= 0x202a && code <= 0x202e || code >= 0x2066 && code <= 0x2069; })) return false;
  return value.split('/').every(part => part && part.trim() === part && part !== '.' && part !== '..' && !part.startsWith('.')
    && !/^(?:recovery|move-stage|rayan-sync|rayan-sync-control|tmp|temp)$/i.test(part) && !/(?:\.tmp|\.part|\.partial|~)$/i.test(part));
}
function parseCounts(value: unknown): RadioTransferCounts {
  if (!object(value) || !integer(value.total) || TRANSFER_STATUSES.some(status => !integer(value[status]))) return invalid();
  const counts = { total: value.total, queued: Number(value.queued), running: Number(value.running), verified: Number(value.verified), failed: Number(value.failed), blocked: Number(value.blocked), waiting: Number(value.waiting) };
  if (TRANSFER_STATUSES.reduce((sum, status) => sum + counts[status], 0) !== counts.total) return invalid();
  return counts;
}
function parseError(value: unknown): RadioTransferError | null {
  if (value === null) return null;
  if (!object(value) || !member(value.code, FAILURE_CODES) || !member(value.phase, PHASES) || !member(value.class, FAILURE_CLASSES)) return invalid();
  return { code: value.code, phase: value.phase, class: value.class };
}
function parseRun(value: unknown, now: number): RadioTransferRun {
  if (!object(value) || typeof value.runId !== 'string' || !/^\d{1,20}$/.test(value.runId)
    || !integer(value.attempt, 1) || value.attempt > 1000 || !member(value.mode, MODES) || !member(value.status, RUN_STATUSES) || !member(value.phase, PHASES)
    || !timestamp(value.startedAt) || !timestamp(value.updatedAt) || !nullableTimestamp(value.finishedAt) || !timestamp(value.receivedAt)
    || value.checkpointRevision !== null && !integer(value.checkpointRevision, 1)
    || value.url !== `https://github.com/moneersh/RayanRadio/actions/runs/${value.runId}`) return invalid();
  if (Date.parse(value.updatedAt) < Date.parse(value.startedAt) || Date.parse(value.receivedAt) > now + 300000
    || Date.parse(value.updatedAt) > now + 300000 || (['complete', 'failed', 'conflicts'].includes(value.status)) !== (value.finishedAt !== null)
    || value.finishedAt !== null && (value.finishedAt < value.startedAt || value.finishedAt > value.updatedAt)) return invalid();
  return {
    runId: value.runId, attempt: value.attempt, mode: value.mode, status: value.status, phase: value.phase,
    startedAt: value.startedAt, updatedAt: value.updatedAt, finishedAt: value.finishedAt, receivedAt: value.receivedAt, url: value.url,
    checkpointRevision: value.checkpointRevision, counts: parseCounts(value.counts), error: parseError(value.error),
  };
}
function parseSnapshot(value: unknown, now: number): RadioTransferSnapshot {
  const run = parseRun(value, now);
  if (!object(value) || value.version !== 1 || value.serviceId !== 332 || !integer(value.sequence, 1)
    || !nullableTimestamp(value.scanAt) || typeof value.truncated !== 'boolean' || !Array.isArray(value.items) || value.items.length > 100
    || !object(value.storage) || value.storage.usedBytes !== null && !integer(value.storage.usedBytes)
    || value.storage.warning !== null && typeof value.storage.warning !== 'boolean') return invalid();
  if (value.scanAt !== null && Date.parse(value.scanAt) > Date.parse(run.updatedAt)) return invalid();
  const seen = new Set<string>();
  const items = value.items.map((item): RadioTransferItem => {
    if (!object(item) || typeof item.id !== 'string' || !/^[a-f0-9]{16,64}$/.test(item.id) || seen.has(item.id)
      || !displayPath(item.path) || item.from !== null && !displayPath(item.from) || !member(item.type, TYPES)
      || item.side !== 'drive' && item.side !== 'ftp' && !(item.side === 'both' && ['blocked', 'waiting'].includes(item.type))
      || item.sourceSide !== null && !member(item.sourceSide, ['drive', 'ftp', 'approved'])
      || !member(item.status, TRANSFER_STATUSES) || item.bytes !== null && !integer(item.bytes)
      || item.reason !== null && !member(item.reason, REASONS)) return invalid();
    seen.add(item.id);
    return { id: item.id, path: item.path, from: item.from, type: item.type, side: item.side as RadioTransferItem['side'], sourceSide: item.sourceSide as RadioTransferItem['sourceSide'], status: item.status, bytes: item.bytes, reason: item.reason };
  });
  if (items.length > run.counts.total || value.truncated !== (items.length < run.counts.total)
    || TRANSFER_STATUSES.some(status => items.filter(item => item.status === status).length > run.counts[status])) return invalid();
  return { ...run, version: 1, serviceId: 332, sequence: value.sequence, scanAt: value.scanAt, items, truncated: value.truncated, storage: { usedBytes: value.storage.usedBytes, warning: value.storage.warning } };
}

/** Only typed, bounded display fields reach the monitor. Links are bound to the station repository. */
export function parseRadioTransferReport(value: unknown, now = Date.now()): RadioTransferReport {
  if (!object(value) || value.source !== 'broadcast-sync' || value.serviceId !== 332 || !timestamp(value.fetchedAt) || Date.parse(value.fetchedAt) > now + 300000
    || value.staleAfterSeconds !== 120 || !object(value.schedule) || value.schedule.timeZone !== 'UTC' || value.schedule.requestedIntervalMinutes !== 15
    || !Array.isArray(value.schedule.minutes) || value.schedule.minutes.length !== 4 || value.schedule.minutes.some((minute, index) => minute !== [7, 22, 37, 52][index])
    || !Array.isArray(value.runs) || value.runs.length > 20) return invalid();
  const latest = value.latest === null ? null : parseSnapshot(value.latest, now);
  const selected = value.selected === null ? null : parseSnapshot(value.selected, now);
  const seen = new Set<string>();
  const runs = value.runs.map(row => {
    const run = parseRun(row, now);
    const key = `${run.runId}/${run.attempt}`;
    if (seen.has(key)) return invalid();
    seen.add(key);
    return run;
  });
  return { source: 'broadcast-sync', serviceId: 332, fetchedAt: value.fetchedAt, schedule: { minutes: [7, 22, 37, 52], timeZone: 'UTC', requestedIntervalMinutes: 15 }, staleAfterSeconds: 120, latest, selected, runs };
}

export function transferDirection(item: RadioTransferItem): string {
  const destination = item.side === 'drive' ? 'Google Drive' : item.side === 'ftp' ? 'MediaCP' : null;
  if (!destination) return 'Google Drive ↔ MediaCP';
  const source = item.sourceSide === 'drive' ? 'Google Drive' : item.sourceSide === 'ftp' ? 'MediaCP' : item.sourceSide === 'approved' ? 'Approved folder' : null;
  return source && source !== destination ? `${source} → ${destination}` : destination;
}
export const transferStatusLabel = (status: TransferStatus): string => ({ queued: 'Queued', running: 'Running', verified: 'Verified', failed: 'Failed', blocked: 'Blocked', waiting: 'Waiting' }[status]);
export const transferOperationLabel = (type: RadioTransferItem['type']): string => ({ copy: 'Copy file', move: 'Move or rename', remove: 'Delete file', mkdir: 'Create folder', rmdir: 'Remove empty folder', blocked: 'Blocked', waiting: 'Waiting' }[type]);
export const transferModeLabel = (mode: RadioTransferRun['mode']): string => ({ apply: 'Library sync', 'dry-run': 'Dry run', initialize: 'Initial tracking', 'verify-mirror': 'Connection verification' }[mode]);
export const transferPhaseLabel = (phase: RadioTransferRun['phase']): string => ({ setup: 'Preparing the runner', preflight: 'Checking requirements', checkpoint: 'Reading saved library state', access: 'Checking library access', inventory: 'Scanning libraries', initialize: 'Preparing initial tracking', approved: 'Checking approved recordings', planning: 'Comparing libraries', journal: 'Saving operation progress', backup: 'Saving a recovery copy', copy: 'Copying a file', move: 'Moving a file', remove: 'Deleting a file', directory: 'Synchronizing folders', commit: 'Saving sync results', complete: 'Finished' }[phase]);
export function transferRunLabel(run: RadioTransferRun): string {
  return run.status === 'complete' && run.mode === 'dry-run' ? 'Plan checked' : ({ starting: 'Starting', running: 'Running', complete: 'Complete', failed: 'Failed', conflicts: 'Needs review' }[run.status]);
}
export const transferReasonLabel = (reason: RadioTransferItem['reason']): string => reason === null ? '' : ({ conflict: 'Conflicting library changes need review.', waiting_for_stability: 'Waiting for the source file to finish changing.', run_budget: 'Waiting for the next run allowance.', unsupported_file: 'File format is not supported.', source_changed: 'The source changed during this run.', destination_changed: 'The destination changed during this run.', verification_failed: 'The operation could not be verified.', access_denied: 'Library access could not be verified.', quota: 'Available storage needs attention.', unknown: 'No further detail was reported.' }[reason]);
export const transferFailureLabel = (failure: RadioTransferError['class']): string => ({ authentication: 'Library sign-in could not be verified.', authorization: 'Library access was denied.', not_found: 'A required file or folder could not be found.', tls: 'Secure connection checks failed.', timeout: 'A library connection timed out.', connection: 'The connection to a library failed.', transfer_limit: 'The run transfer limit was reached.', quota: 'Available storage prevented the operation.', invalid_response: 'A library response could not be verified.', unknown: 'No further error detail was reported.' }[failure]);
