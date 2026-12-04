#!/usr/bin/env node
import { createReadStream } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, lstat, stat, mkdir, mkdtemp, rm, statfs } from 'node:fs/promises';
import path from 'node:path';
import { validateLibraryConfig, validateLibraryRemote } from './library-sync.mjs';
import { executeTool, safeRelativePath, validateAudioProbe, downloadTransferAllowance, TOOL_FAILURE_CLASSES, TOOL_FAILURE_HINTS } from './sync.mjs';
import { verifyOfficialChain } from './check-ftps.mjs';
import { validateMirrorState, buildMirrorBaseline, reconcileMirrorState, planMirror, planApprovedIngest, isMirrorAudioPath } from './mirror-plan.mjs';

export const MIRROR_CONTROL_DIRECTORY = '.rayan-sync';
export const MIRROR_ACCESS_MARKER = '.rayan-sync-access';
export const MIRROR_FAILURE_PHASES = Object.freeze(['preflight', 'checkpoint', 'access', 'inventory', 'initialize', 'approved', 'planning', 'journal', 'backup', 'copy', 'move', 'remove', 'directory', 'commit', 'complete']);
export const MIRROR_PRECONDITION_REASONS = Object.freeze(['missing_file', 'not_file', 'size_mismatch', 'identity_mismatch', 'hash_mismatch', 'modification_time']);
const CONTROL_LIMIT = 8 * 1024 * 1024;
const JOURNAL_WORK_MILLISECONDS = 25 * 60 * 1000;
const fail = code => { throw new Error(code); };
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const canonical = value => value.normalize('NFC').toLocaleLowerCase('en-US');
const digest = (value, algorithm = 'sha256') => createHash(algorithm).update(value).digest('hex');
const parse = text => { try { return JSON.parse(text); } catch { fail('mirror_invalid_json'); } };
const safeError = error => /^[a-z0-9_]+$/.test(error?.message) ? error.message : 'mirror_sync_failed';
const isControl = relative => relative === MIRROR_ACCESS_MARKER || relative === MIRROR_CONTROL_DIRECTORY || relative.startsWith(MIRROR_CONTROL_DIRECTORY + '/');
const remotePath = (remote, root, relative = '') => `${remote}:${[root, relative].filter(Boolean).join('/')}`;
async function hashFile(file) {
  const hash = createHash('md5');
  for await (const data of createReadStream(file)) hash.update(data);
  return hash.digest('hex');
}
async function privateOwnedFile(file) {
  const info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 || typeof process.getuid === 'function' && info.uid !== process.getuid()) fail('private_owned_file_required');
  return readFile(file, 'utf8');
}

function normalizeInventory(items, side) {
  if (!Array.isArray(items) || items.length > 100_000) fail('mirror_invalid_inventory');
  const files = [], directories = [], seen = new Set();
  let usedBytes = 0;
  for (const item of items) {
    if (!record(item) || typeof item.Path !== 'string' || typeof item.IsDir !== 'boolean') fail('mirror_invalid_inventory');
    safeRelativePath(item.Path, { allowHidden: true });
    const key = canonical(item.Path);
    if (seen.has(key)) fail('mirror_ambiguous_inventory');
    seen.add(key);
    if (!item.IsDir) {
      if (!integer(item.Size)) fail('mirror_unknown_file_size');
      usedBytes += item.Size;
      if (!integer(usedBytes)) fail('mirror_invalid_storage_total');
    }
    if (isControl(item.Path) || item.Path.split('/').some(part => part.startsWith('.'))) continue;
    if (item.IsDir) { directories.push({ path: item.Path, ...(side === 'drive' ? { id: item.ID || '' } : {}) }); continue; }
    if (!isMirrorAudioPath(item.Path)) { files.push({ path: item.Path, size: item.Size, md5: '', id: item.ID || '', modified: Date.parse(item.ModTime) || 0 }); continue; }
    const md5 = item.Hashes?.MD5 || item.Hashes?.md5 || '';
    if (md5 && !/^[a-f0-9]{32}$/i.test(md5)) fail('mirror_invalid_hash');
    if (side === 'drive' && (!md5 || typeof item.ID !== 'string' || !item.ID)) fail('mirror_drive_identity_required');
    files.push({ path: item.Path, size: item.Size, md5: md5.toLowerCase(), id: side === 'drive' ? item.ID : '', modified: Date.parse(item.ModTime) || 0 });
  }
  return { files, directories, usedBytes };
}

/** Tools never log their output. The public fixture harness may use this same scoped adapter. */
export function createMirrorRemoteTools(config, { run = executeTool, signal } = {}) {
  validateLibraryConfig(config);
  const base = ['--config', config.rcloneConfig, '--contimeout', '20s', '--timeout', '90s', '--retries', '2', '--low-level-retries', '2', '--transfers', '1', '--checkers', '1', '--stats', '0', '--log-level', 'ERROR'];
  const invoke = args => run(config.rcloneBinary, [...args, ...base], { signal });
  const driveFlags = ['--drive-root-folder-id', config.libraryFolderId, '--drive-skip-shortcuts', '--drive-skip-gdocs'];
  const approvedFlags = ['--drive-root-folder-id', config.approvedFolderId, '--drive-skip-shortcuts', '--drive-skip-gdocs'];
  const drive = args => invoke([...args, ...driveFlags]);
  const ftp = args => invoke([...args, ...(config.destinationCaFile ? ['--ca-cert', config.destinationCaFile] : [])]);
  const approved = args => invoke([...args, ...approvedFlags]);
  const driveRoot = `${config.libraryRemote}:`, ftpRoot = remotePath(config.destinationRemote, config.mediaRoot), sourceRoot = `${config.sourceRemote}:`;
  const file = (side, relative = '') => {
    if (relative) safeRelativePath(relative, { allowHidden: true });
    if (side === 'drive') return driveRoot + relative;
    if (side === 'ftp') return remotePath(config.destinationRemote, config.mediaRoot, relative);
    if (side === 'approved') return sourceRoot + relative;
    fail('mirror_invalid_side');
  };
  const command = (side, args) => side === 'drive' ? drive(args) : side === 'ftp' ? ftp(args) : side === 'approved' ? approved(args) : fail('mirror_invalid_side');
  const readText = async (side, relative, optional = false) => {
    try {
      const text = await command(side, ['cat', file(side, relative), '--head', String(CONTROL_LIMIT + 1)]);
      if (Buffer.byteLength(text) > CONTROL_LIMIT) fail('mirror_control_file_too_large');
      return text;
    } catch (error) { if (optional && error.failureClass === 'not_found') return null; throw error; }
  };
  const writeText = async (side, relative, text, { immutable = false } = {}) => {
    if (typeof text !== 'string' || Buffer.byteLength(text) > CONTROL_LIMIT) fail('mirror_invalid_control_file');
    if (!(relative === MIRROR_ACCESS_MARKER || relative.startsWith(MIRROR_CONTROL_DIRECTORY + '/'))) fail('mirror_invalid_control_path');
    const directory = await mkdtemp(path.join(config.stateDirectory, 'mirror-control-'));
    const local = path.join(directory, 'control.json');
    try {
      await writeFile(local, text, { mode: 0o600 });
      await command(side, ['copyto', local, file(side, relative), '--inplace=false', ...(immutable ? ['--immutable', '--ignore-existing'] : [])]);
      const copied = await readText(side, relative);
      if (copied !== text) fail('mirror_control_write_verification_failed');
    } finally { await rm(directory, { recursive: true, force: true }); }
  };
  const listInventory = async side => {
    const root = file(side);
    const args = ['lsjson', root, '--recursive', ...(side === 'drive' ? ['--exclude', '/.rayan-sync/**', '--exclude', '/.rayan-sync-access'] : [])];
    if (side === 'drive' || side === 'approved') args.push('--hash', '--hash-type', 'MD5');
    else args.push('--no-mimetype');
    return normalizeInventory(parse(await command(side, args)), side === 'approved' ? 'drive' : side);
  };
  const statFile = async (side, relative) => {
    try {
      const args = ['lsjson', file(side, relative), '--stat', ...(side === 'ftp' ? ['--no-mimetype'] : ['--hash', '--hash-type', 'MD5'])];
      const raw = parse(await command(side, args));
      if (raw.IsDir === true) return { path: relative, directory: true, id: raw.ID || '' };
      if (isControl(relative)) return { path: relative, size: raw.Size, md5: (raw.Hashes?.MD5 || raw.Hashes?.md5 || '').toLowerCase(), id: raw.ID || '', modified: Date.parse(raw.ModTime) || 0 };
      return normalizeInventory([{ ...raw, Path: relative }], side === 'approved' ? 'drive' : side).files[0] || { path: relative, unmanaged: true };
    } catch (error) { if (error.failureClass === 'not_found') return null; throw error; }
  };
  const hashFtp = async files => {
    if (!files.length) return new Map();
    const byPath = new Map(files.map(item => [item.path, item]));
    const bytes = files.reduce((total, item) => total + item.size, 0);
    if (!integer(bytes) || bytes > config.quotaBytes) fail('mirror_hash_budget_exceeded');
    const directory = await mkdtemp(path.join(config.stateDirectory, 'mirror-hashes-'));
    const names = path.join(directory, 'files.txt');
    try {
      await writeFile(names, files.map(item => safeRelativePath(item.path, { allowHidden: true })).join('\n') + '\n', { mode: 0o600 });
      const text = await ftp(['hashsum', 'MD5', ftpRoot, '--download', '--files-from-raw', names, '--max-transfer', `${downloadTransferAllowance(Math.max(1, bytes))}B`, '--cutoff-mode', 'HARD', '--multi-thread-streams', '0']);
      const hashes = new Map();
      for (const line of text.split(/\r?\n/).filter(Boolean)) {
        const match = /^([a-f0-9]{32})\s{2}(.+)$/i.exec(line);
        if (!match || !byPath.has(match[2]) || hashes.has(match[2])) fail('mirror_invalid_hash_response');
        hashes.set(match[2], match[1].toLowerCase());
      }
      if (hashes.size !== byPath.size) fail('mirror_incomplete_hash_response');
      return hashes;
    } finally { await rm(directory, { recursive: true, force: true }); }
  };
  const driveSpace = async () => {
    const quota = parse(await drive(['about', driveRoot, '--json']));
    if (!integer(quota.free)) fail('drive_free_space_unavailable');
    return quota.free;
  };
  return { drive, ftp, approved, command, file, driveRoot, ftpRoot, sourceRoot, readText, writeText,
    readControl: (name, optional) => readText('drive', MIRROR_CONTROL_DIRECTORY + '/' + safeRelativePath(name), optional),
    writeControl: (name, value, options) => writeText('drive', MIRROR_CONTROL_DIRECTORY + '/' + safeRelativePath(name), typeof value === 'string' ? value : JSON.stringify(value), options),
    listInventory, statFile, hashFtp, driveSpace };
}

const markerBody = config => JSON.stringify({ version: 1, serviceId: 332, libraryFolderId: config.libraryFolderId, destinationHost: config.destinationHost, destinationPort: config.destinationPort, mediaRoot: config.mediaRoot });
function validateJournal(journal, config) {
  if (!record(journal) || journal.version !== 1 || journal.scope !== markerBody(config) || typeof journal.id !== 'string' || !/^[a-f0-9-]{36}$/.test(journal.id)
    || !integer(journal.baseRevision) || !integer(journal.completed) || !Array.isArray(journal.operations) || journal.completed > journal.operations.length
    || journal.operations.length > 100_000 || !Array.isArray(journal.consumed) || !['approved', 'mirror'].includes(journal.kind)) fail('mirror_invalid_journal');
  for (const op of journal.operations) {
    if (!record(op) || !['copy', 'remove', 'move', 'mkdir', 'rmdir'].includes(op.type) || !['drive', 'ftp'].includes(op.side)) fail('mirror_invalid_journal_operation');
    safeRelativePath(op.path);
    if (isControl(op.path)) fail('mirror_protected_path');
    if (op.from !== undefined) { safeRelativePath(op.from); if (isControl(op.from)) fail('mirror_protected_path'); }
    if (op.type === 'copy') {
      if (!['drive', 'ftp', 'approved'].includes(op.sourceSide)) fail('mirror_invalid_journal_operation');
      safeRelativePath(op.sourcePath);
      if (!isMirrorAudioPath(op.path) || !isMirrorAudioPath(op.sourcePath)) fail('mirror_invalid_journal_operation');
    }
    if (['copy', 'remove', 'move'].includes(op.type) && (!integer(op.size) || op.size < 1 || typeof op.md5 !== 'string' || !/^[a-f0-9]{32}$/.test(op.md5))) fail('mirror_invalid_journal_operation');
    if (['remove', 'move'].includes(op.type) && (!isMirrorAudioPath(op.path) || op.from !== undefined && !isMirrorAudioPath(op.from))) fail('mirror_invalid_journal_operation');
    if (op.caseOnly !== undefined && (typeof op.caseOnly !== 'boolean' || op.caseOnly && (op.type !== 'move' || canonical(op.from) !== canonical(op.path) || op.from === op.path))) fail('mirror_invalid_journal_operation');
    for (const reference of [op.sourceAbsent, op.sourceDirectory].filter(Boolean)) {
      if (!record(reference) || !['drive', 'ftp'].includes(reference.side) || typeof reference.path !== 'string') fail('mirror_invalid_journal_operation');
      safeRelativePath(reference.path);
      if (isControl(reference.path)) fail('mirror_protected_path');
    }
  }
  return journal;
}

export async function runMirrorSync(config, { apply = false, initialize = false, run = executeTool, now = () => Date.now(), allowedMutationPrefix, observe } = {}) {
  validateLibraryConfig(config);
  if (allowedMutationPrefix !== undefined) safeRelativePath(allowedMutationPrefix);
  const transport = validateLibraryRemote(await privateOwnedFile(config.rcloneConfig), config);
  if (transport.knownHostsFile) { const info = await stat(transport.knownHostsFile); if (!info.isFile() || !info.size) fail('sftp_known_hosts_required'); }
  if (config.destinationCaFile) {
    const info = await lstat(config.destinationCaFile);
    if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o022) !== 0 || typeof process.getuid === 'function' && ![0, process.getuid()].includes(info.uid)) fail('trusted_destination_ca_file_required');
    verifyOfficialChain(await readFile(config.destinationCaFile, 'utf8'), now());
  }
  if ((apply || initialize) && !config.inventoryRootVerified) fail('whole_library_inventory_not_verified');
  await mkdir(config.stateDirectory, { recursive: true, mode: 0o700 });
  const stateInfo = await lstat(config.stateDirectory);
  if (!stateInfo.isDirectory() || stateInfo.isSymbolicLink() || (stateInfo.mode & 0o077) !== 0 || typeof process.getuid === 'function' && stateInfo.uid !== process.getuid()) fail('private_state_directory_required');
  const lock = path.join(config.stateDirectory, 'run.lock');
  try { await mkdir(lock, { mode: 0o700 }); } catch (error) { if (error.code === 'EEXIST') fail('another_run_or_stale_lock'); throw error; }
  const runId = randomUUID(), controller = new AbortController(), startedAt = now();
  const deadline = setTimeout(() => controller.abort(), 35 * 60 * 1000);
  deadline.unref();
  const tools = createMirrorRemoteTools(config, { run, signal: controller.signal });
  let phase = 'preflight', checkpoint, journal;
  let report = { serviceId: 332, runId, mode: initialize ? 'initialize' : apply ? 'apply' : 'dry-run', status: 'running', initialized: false, checkpointRevision: null, failurePrecondition: null,
    copied: [], moved: [], removed: [], recovered: [], approvedIngested: [], conflicts: [], plan: { operations: [], conflicts: [], deferred: [], skipped: [], transferFiles: 0, transferBytes: 0, recoveryBytes: 0 }, startedAt: new Date(startedAt).toISOString() };
  const notify = async (kind, detail = {}) => {
    if (typeof observe !== 'function') return;
    let timer;
    try {
      const event = structuredClone({ kind, phase, checkpointRevision: report.checkpointRevision, usedBytes: report.usedBytes, storageWarning: report.storageWarning, ...detail });
      await Promise.race([Promise.resolve().then(() => observe(event)),
        new Promise(resolve => { timer = setTimeout(resolve, 100); })]);
    } catch { /* Optional observers cannot stop or change media synchronization. */ }
    finally { clearTimeout(timer); }
  };
  const setPhase = async value => { if (phase !== value) { phase = value; await notify('phase'); } };
  const requirePrefix = operations => {
    if (!allowedMutationPrefix) return;
    const permitted = p => p === allowedMutationPrefix || p.startsWith(allowedMutationPrefix + '/');
    if (operations.some(op => !permitted(op.path) || op.from && !permitted(op.from) || op.sourceSide !== 'approved' && op.sourcePath && !permitted(op.sourcePath))) fail('mirror_mutation_outside_allowed_prefix');
  };
  const readCheckpoint = async () => {
    const text = await tools.readControl('HEAD.json', true);
    if (text === null) return null;
    const pointer = parse(text);
    if (!record(pointer) || pointer.version !== 1 || typeof pointer.file !== 'string' || !/^checkpoints\/\d+-[a-f0-9-]{36}\.json$/.test(pointer.file)
      || typeof pointer.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(pointer.sha256) || !integer(pointer.revision)) fail('mirror_invalid_checkpoint_pointer');
    if (pointer.pending !== undefined && pointer.pending !== null && (!record(pointer.pending) || !/^[a-f0-9-]{36}$/.test(pointer.pending.id)
      || typeof pointer.pending.file !== 'string' || !/^journals\/[a-f0-9-]{36}\/\d+-[a-f0-9-]{36}\.json$/.test(pointer.pending.file)
      || typeof pointer.pending.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(pointer.pending.sha256))) fail('mirror_invalid_journal_pointer');
    const body = await tools.readControl(pointer.file);
    if (digest(body) !== pointer.sha256) fail('mirror_checkpoint_hash_mismatch');
    const envelope = parse(body);
    if (!record(envelope) || envelope.version !== 1 || envelope.scope !== markerBody(config) || typeof envelope.lastTransactionId !== 'string') fail('mirror_invalid_checkpoint');
    validateMirrorState(envelope.manifest, config);
    if (envelope.manifest.revision !== pointer.revision) fail('mirror_checkpoint_revision_mismatch');
    return { ...envelope, pointer };
  };
  const saveCheckpoint = async (manifest, transactionId) => {
    validateMirrorState(manifest, config);
    const envelope = { version: 1, scope: markerBody(config), manifest, lastTransactionId: transactionId };
    const body = JSON.stringify(envelope), name = `checkpoints/${manifest.revision}-${randomUUID()}.json`;
    await tools.writeControl(name, body, { immutable: true });
    const pointer = { version: 1, file: name, sha256: digest(body), revision: manifest.revision, pending: null };
    await tools.writeControl('HEAD.json', pointer);
    const verified = await readCheckpoint();
    if (verified?.lastTransactionId !== transactionId || verified?.manifest.revision !== manifest.revision) fail('mirror_checkpoint_commit_failed');
    checkpoint = verified;
    report.checkpointRevision = manifest.revision;
  };
  const checkAccess = async () => {
    const expected = markerBody(config);
    const [drive, ftp] = await Promise.all([tools.readText('drive', MIRROR_ACCESS_MARKER), tools.readText('ftp', MIRROR_ACCESS_MARKER)]);
    if (drive !== expected || ftp !== expected) fail('mirror_access_marker_mismatch');
  };
  const snapshot = async (manifest, { forceHashes = false, forceHashPaths = [] } = {}) => {
    const [drive, ftp] = await Promise.all([tools.listInventory('drive'), tools.listInventory('ftp')]);
    const previous = new Map((manifest?.files || []).map(item => [item.path, item]));
    const unknown = [];
    for (const file of ftp.files) {
      if (!isMirrorAudioPath(file.path)) continue;
      const old = previous.get(file.path);
      if (!forceHashes && !forceHashPaths.includes(file.path) && old && old.size === file.size && old.ftpModTime === file.modified) file.md5 = old.md5;
      else {
        if (!forceHashPaths.includes(file.path) && (file.size < 1 || file.size > config.maximumFileBytes || file.modified <= 0 || file.modified > now() - config.minimumAgeSeconds * 1000)) {
          // Surface the first existing guard failure without hashing, retrying or
          // changing the fail-fast policy. Only recent, otherwise valid sources wait.
          const waiting = file.size >= 1 && file.size <= config.maximumFileBytes && file.modified > 0;
          await notify('source-unavailable', { operation: { path: file.path, size: file.size, side: 'ftp', sourceSide: null },
            status: waiting ? 'waiting' : 'blocked', reason: waiting ? 'waiting_for_stability' : 'unknown' });
          fail('mirror_source_not_stable_or_oversized');
        }
        unknown.push(file);
      }
    }
    const hashes = await tools.hashFtp(unknown);
    for (const file of unknown) file.md5 = hashes.get(file.path);
    report.usedBytes = ftp.usedBytes;
    report.storageWarning = ftp.usedBytes >= config.quotaBytes - 2 * config.reserveBytes;
    return { drive, ftp };
  };
  const expectedMatches = async (side, relative, expected, { strong = false } = {}) => {
    const mismatch = reason => { throw Object.assign(new Error('mirror_file_changed_during_run'), { precondition: { side, reason } }); };
    const current = await tools.statFile(side, relative);
    if (!current) mismatch('missing_file');
    if (current.directory || current.unmanaged) mismatch('not_file');
    if (current.size !== expected.size) mismatch('size_mismatch');
    if (expected.id && side !== 'ftp' && current.id !== expected.id) mismatch('identity_mismatch');
    if (side === 'ftp' && strong) current.md5 = (await tools.hashFtp([current])).get(relative);
    if (current.md5 && current.md5 !== expected.md5 || strong && current.md5 !== expected.md5) mismatch('hash_mismatch');
    if (expected.modified !== undefined && expected.modified !== current.modified
      && !(current.md5 === expected.md5 && (side !== 'ftp' || strong) && current.modified > 0 && current.modified <= now() - config.minimumAgeSeconds * 1000)) mismatch('modification_time');
    return current;
  };
  const copyVerified = async (sourceSide, sourcePath, targetSide, targetPath, expected, { audio = true, recovery = false } = {}) => {
    const existing = recovery ? await tools.readText('drive', targetPath + '.record.json', true) : null;
    if (existing) {
      const receipt = parse(existing);
      if (receipt.size !== expected.size || receipt.md5 !== expected.md5) fail('mirror_recovery_conflict');
      const recovered = parse(await tools.drive(['lsjson', tools.file('drive', targetPath), '--stat', '--hash', '--hash-type', 'MD5']));
      if (recovered.Size !== expected.size || (recovered.Hashes?.MD5 || recovered.Hashes?.md5) !== expected.md5) fail('mirror_recovery_verification_failed');
      return;
    }
    // A previous attempt may have finished the immutable copy but not its
    // receipt. Reuse verified bytes even if Drive has since filled up.
    const unreceipted = recovery ? await tools.statFile('drive', targetPath) : null;
    if (unreceipted) {
      if (unreceipted.directory || unreceipted.size !== expected.size || unreceipted.md5 !== expected.md5) fail('mirror_recovery_verification_failed');
      await tools.writeText('drive', targetPath + '.record.json', JSON.stringify({ version: 1, size: expected.size, md5: expected.md5 }));
      return;
    }
    if (recovery && sourceSide === 'drive') {
      // Keep recovery bytes inside Drive when a verified identical copy is
      // already there. The active FTP file is still hashed before and after
      // backup by applyOperation; no FTP identity or content check is skipped.
      await expectedMatches('drive', sourcePath, expected, { strong: true });
      if (await tools.driveSpace() < expected.size) fail('drive_storage_changed_during_run');
      await checkAccess();
      await tools.drive(['copyto', tools.file('drive', sourcePath), tools.file('drive', targetPath), '--ignore-existing', '--immutable', '--inplace=false']);
      await expectedMatches('drive', sourcePath, expected, { strong: true });
      const recovered = await tools.statFile('drive', targetPath);
      if (!recovered || recovered.directory || recovered.size !== expected.size || recovered.md5 !== expected.md5) fail('mirror_recovery_verification_failed');
      await tools.writeText('drive', targetPath + '.record.json', JSON.stringify({ version: 1, size: expected.size, md5: expected.md5 }));
      return;
    }
    const directory = await mkdtemp(path.join(config.stateDirectory, 'mirror-stage-'));
    const local = path.join(directory, `recording${path.extname(sourcePath).toLowerCase()}`);
    try {
      const allowance = downloadTransferAllowance(expected.size), disk = await statfs(directory);
      if (Number(disk.bavail) * Number(disk.bsize) < allowance + expected.size + 64 * 1024 * 1024) fail('insufficient_staging_space');
      await expectedMatches(sourceSide, sourcePath, expected, { strong: sourceSide === 'ftp' });
      await tools.command(sourceSide, ['copyto', tools.file(sourceSide, sourcePath), local, '--ignore-existing', '--immutable', '--inplace=false', '--max-transfer', `${allowance}B`, '--cutoff-mode', 'HARD', '--multi-thread-streams', '0']);
      if ((await stat(local)).size !== expected.size || await hashFile(local) !== expected.md5) fail('mirror_staged_source_changed');
      if (audio) validateAudioProbe(parse(await run(config.ffprobeBinary, ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', 'mp3,aac', '-show_entries', 'format=format_name,duration:stream=codec_type,codec_name:stream_disposition=attached_pic', '-of', 'json', local], { signal: controller.signal })));
      await expectedMatches(sourceSide, sourcePath, expected, { strong: sourceSide === 'ftp' });
      const [ftpUsage, free] = await Promise.all([tools.listInventory('ftp'), tools.driveSpace()]);
      if (targetSide === 'ftp' && ftpUsage.usedBytes + expected.size + config.reserveBytes > config.quotaBytes) fail('storage_changed_during_run');
      if (targetSide === 'drive' && free < expected.size) fail('drive_storage_changed_during_run');
      const target = recovery ? null : await tools.statFile(targetSide, targetPath);
      if (target) {
        if (targetSide === 'ftp' && !target.directory && !target.unmanaged) target.md5 = (await tools.hashFtp([target])).get(targetPath);
        if (!target.directory && !target.unmanaged && target.size === expected.size && target.md5 === expected.md5) return;
        fail('mirror_destination_changed_during_run');
      }
      await checkAccess();
      await tools.command(targetSide, ['copyto', local, tools.file(targetSide, targetPath), '--ignore-existing', '--immutable', '--inplace=false', ...(targetSide === 'ftp' ? ['--partial-suffix', '.rayan-partial'] : [])]);
      if (targetSide === 'ftp') await expectedMatches('ftp', targetPath, { size: expected.size, md5: expected.md5 }, { strong: true });
      else {
        const uploaded = parse(await tools.drive(['lsjson', tools.file('drive', targetPath), '--stat', '--hash', '--hash-type', 'MD5']));
        if (uploaded.Size !== expected.size || (uploaded.Hashes?.MD5 || uploaded.Hashes?.md5) !== expected.md5) fail('mirror_upload_hash_verification_failed');
      }
      if (recovery) await tools.writeText('drive', targetPath + '.record.json', JSON.stringify({ version: 1, size: expected.size, md5: expected.md5 }));
    } finally { await rm(directory, { recursive: true, force: true }); }
  };
  const backup = async (op, activePath, transaction) => {
    await setPhase('backup');
    const relative = `${MIRROR_CONTROL_DIRECTORY}/recovery/${transaction.id}/${op.side}/${activePath}`;
    const expected = op.expected || { size: op.size, md5: op.md5 };
    const driveSource = op.side === 'ftp' && op.sourceSide === 'drive' && op.sourcePath
      && op.sourceExpected?.size === expected.size && op.sourceExpected?.md5 === expected.md5;
    await copyVerified(driveSource ? 'drive' : op.side, driveSource ? op.sourcePath : activePath, 'drive', relative,
      driveSource ? op.sourceExpected : expected, { audio: false, recovery: true });
    if (!report.recovered.some(item => item.side === op.side && item.path === activePath)) report.recovered.push({ side: op.side, path: activePath, bytes: op.size });
  };
  const checkIntent = async op => {
    if (op.sourceAbsent) {
      const current = await tools.listInventory(op.sourceAbsent.side);
      if ([...current.files, ...current.directories].some(item => item.path === op.sourceAbsent.path)) fail('mirror_initiating_change_reversed');
    }
    if (op.sourceDirectory) {
      const current = await tools.listInventory(op.sourceDirectory.side);
      const directory = current.directories.find(item => item.path === op.sourceDirectory.path);
      if (!directory || op.sourceDirectory.id && directory.id !== op.sourceDirectory.id) fail('mirror_initiating_change_reversed');
    }
    if (op.sourceSide && op.sourcePath) await expectedMatches(op.sourceSide, op.sourcePath, op.sourceExpected || { size: op.size, md5: op.md5 }, { strong: op.sourceSide === 'ftp' });
  };
  const applyOperation = async (op, transaction) => {
    await checkAccess();
    await setPhase(['mkdir', 'rmdir'].includes(op.type) ? 'directory' : op.type);
    await checkIntent(op);
    if (op.type === 'move' && op.caseOnly) {
      await setPhase('move');
      const temporary = `${MIRROR_CONTROL_DIRECTORY}/move-stage/${transaction.id}/${digest(op.from + '\n' + op.path)}${path.extname(op.path)}`;
      let staged = await tools.statFile(op.side, temporary);
      const active = await tools.listInventory(op.side);
      const old = active.files.find(item => item.path === op.from), target = active.files.find(item => item.path === op.path);
      if (!staged && !old) {
        await expectedMatches(op.side, op.path, { size: op.size, md5: op.md5, ...(op.side === 'drive' && op.expected?.id ? { id: op.expected.id } : {}) }, { strong: true });
        return;
      }
      if (!staged) {
        if (target) fail('mirror_move_destination_exists');
        await expectedMatches(op.side, op.from, op.expected || { size: op.size, md5: op.md5 }, { strong: true });
        await backup(op, op.from, transaction);
        await expectedMatches(op.side, op.from, op.expected || { size: op.size, md5: op.md5 }, { strong: true });
        await checkIntent(op); await checkAccess();
        await tools.command(op.side, ['moveto', tools.file(op.side, op.from), tools.file(op.side, temporary), '--ignore-existing', '--immutable']);
        staged = await tools.statFile(op.side, temporary);
      } else if (old || target) fail('mirror_move_destination_exists');
      const expected = { size: op.size, md5: op.md5, ...(op.side === 'drive' && op.expected?.id ? { id: op.expected.id } : {}) };
      await expectedMatches(op.side, temporary, expected, { strong: true });
      await checkIntent(op); await checkAccess();
      await tools.command(op.side, ['moveto', tools.file(op.side, temporary), tools.file(op.side, op.path), '--ignore-existing', '--immutable']);
      await expectedMatches(op.side, op.path, expected, { strong: true });
      report.moved.push({ side: op.side, from: op.from, path: op.path, bytes: op.size });
      return;
    }
    if (op.type === 'mkdir') {
      await setPhase('directory');
      const current = await tools.statFile(op.side, op.path);
      if (current && !current.directory) fail('mirror_directory_path_conflict');
      if (!current) await tools.command(op.side, ['mkdir', tools.file(op.side, op.path)]);
      return;
    }
    if (op.type === 'rmdir') {
      await setPhase('directory');
      if (!await tools.statFile(op.side, op.path)) return;
      // rmdir refuses nonempty directories; there is deliberately no purge fallback.
      await tools.command(op.side, ['rmdir', tools.file(op.side, op.path)]);
      return;
    }
    if (op.type === 'copy') {
      await setPhase('copy');
      await copyVerified(op.sourceSide, op.sourcePath, op.side, op.path, op.sourceExpected || { size: op.size, md5: op.md5 });
      report.copied.push({ side: op.side, path: op.path, bytes: op.size, verified: 'md5' });
      if (op.sourceSide === 'approved') report.approvedIngested.push({ path: op.path, bytes: op.size });
      return;
    }
    if (op.type === 'move' && op.sourceSide && op.sourcePath) await expectedMatches(op.sourceSide, op.sourcePath, op.sourceExpected || { size: op.size, md5: op.md5 }, { strong: op.sourceSide === 'ftp' });
    const current = await tools.statFile(op.side, op.type === 'move' ? op.from : op.path);
    if (!current) {
      if (op.type === 'move') await expectedMatches(op.side, op.path, { size: op.size, md5: op.md5 }, { strong: true });
      return;
    }
    await expectedMatches(op.side, op.type === 'move' ? op.from : op.path, op.expected || { size: op.size, md5: op.md5 }, { strong: true });
    await backup(op, op.type === 'move' ? op.from : op.path, transaction);
    await expectedMatches(op.side, op.type === 'move' ? op.from : op.path, op.expected || { size: op.size, md5: op.md5 }, { strong: true });
    await checkIntent(op);
    await checkAccess();
    if (op.type === 'remove') {
      await setPhase('remove');
      await tools.command(op.side, ['deletefile', tools.file(op.side, op.path), ...(op.side === 'drive' ? ['--drive-use-trash=true'] : [])]);
      if (await tools.statFile(op.side, op.path)) fail('mirror_removal_verification_failed');
      report.removed.push({ side: op.side, path: op.path, bytes: op.size });
    } else {
      await setPhase('move');
      if (op.sourceSide && op.sourcePath) await expectedMatches(op.sourceSide, op.sourcePath, op.sourceExpected || { size: op.size, md5: op.md5 }, { strong: op.sourceSide === 'ftp' });
      const target = await tools.statFile(op.side, op.path);
      if (target) fail('mirror_move_destination_exists');
      await tools.command(op.side, ['moveto', tools.file(op.side, op.from), tools.file(op.side, op.path), '--ignore-existing', '--immutable']);
      if (await tools.statFile(op.side, op.from)) fail('mirror_move_source_remains');
      const expected = { size: op.size, md5: op.md5, ...(op.side === 'drive' && current.id ? { id: current.id } : {}) };
      await expectedMatches(op.side, op.path, expected, { strong: true });
      report.moved.push({ side: op.side, from: op.from, path: op.path, bytes: op.size });
    }
  };
  const saveJournal = async value => {
    await setPhase('journal'); validateJournal(value, config);
    const name = `journals/${value.id}/${value.completed}-${randomUUID()}.json`, body = JSON.stringify(value);
    await tools.writeControl(name, body, { immutable: true });
    const pointer = { ...checkpoint.pointer, pending: { id: value.id, file: name, sha256: digest(body) } };
    await tools.writeControl('HEAD.json', pointer);
    checkpoint = await readCheckpoint();
    if (checkpoint.pointer.pending?.id !== value.id || checkpoint.pointer.pending?.sha256 !== pointer.pending.sha256) fail('mirror_journal_commit_failed');
    journal = value;
  };
  const refreshPendingRenamePaths = async value => {
    validateJournal(value, config); requirePrefix(value.operations);
    if (value.baseRevision !== checkpoint.manifest.revision) return value;
    let drive, operations = value.operations;
    for (let index = value.completed; index < operations.length; index++) {
      const op = operations[index];
      if (op.type !== 'move' || op.action !== 'rename' || op.caseOnly || op.side !== 'ftp' || op.sourceSide !== 'drive' || !op.sourceExpected?.id
        || op.sourceExpected.size !== op.size || op.sourceExpected.md5 !== op.md5
        || op.expected?.size !== op.size || op.expected?.md5 !== op.md5
        || !op.sourceAbsent || op.sourceAbsent.side !== 'drive' || op.sourceAbsent.path !== op.from || op.sourceAbsent.exact !== true || op.sourceAbsent.directory
        || op.sourcePath !== op.path || await tools.statFile('drive', op.sourcePath)) continue;
      drive ||= await tools.listInventory('drive');
      const identities = drive.files.filter(file => file.id === op.sourceExpected.id);
      if (identities.length > 1) fail('mirror_ambiguous_inventory');
      const source = identities[0];
      // A second filename-only rename can arrive while an earlier batch is
      // pending. Follow its stable identity only; edits, relocations, reversals
      // and case-only changes still require the original guards to succeed.
      if (!source || !isMirrorAudioPath(source.path) || path.posix.dirname(source.path) !== path.posix.dirname(op.sourcePath)
        || canonical(source.path) === canonical(op.path) || canonical(source.path) === canonical(op.from)) continue;
      const next = { ...op, path: source.path, sourcePath: source.path };
      await setPhase('move');
      requirePrefix([next]);
      if (operations.some((other, otherIndex) => otherIndex !== index && [other.path, other.from].filter(Boolean).some(relative => canonical(relative) === canonical(next.path)))) fail('mirror_move_destination_exists');
      await checkIntent(next);
      // Never retarget an operation that may already have moved before a
      // journal write failed. Preserve its old recovery history for review.
      await expectedMatches('ftp', op.from, op.expected || { size: op.size, md5: op.md5 }, { strong: true });
      if (await tools.statFile('ftp', op.path) || await tools.statFile('ftp', next.path)) fail('mirror_move_destination_exists');
      operations = operations.map((item, itemIndex) => itemIndex === index ? next : item);
    }
    if (operations === value.operations) return value;
    // Publish a new checked generation before any active file mutation; old
    // immutable generations and completed operations remain intact.
    await saveJournal({ ...value, operations });
    report.plan.operations = operations.slice(value.completed);
    await notify('plan', { plan: report.plan, scanned: false });
    return journal;
  };
  const finishJournal = async value => {
    const paths = [...new Set(value.operations.flatMap(op => ['copy', 'remove', 'move'].includes(op.type) ? [op.path, ...(op.from ? [op.from] : [])] : []))];
    const current = await snapshot(checkpoint.manifest, { forceHashPaths: paths });
    const final = new Map();
    for (const op of value.operations) {
      if (op.type === 'copy') final.set(op.path, { present: true, size: op.size, md5: op.md5, side: value.kind === 'approved' ? 'drive' : null });
      else if (op.type === 'remove') final.set(op.path, { present: false });
      else if (op.type === 'move') { final.set(op.from, { present: false }); final.set(op.path, { present: true, size: op.size, md5: op.md5 }); }
    }
    for (const [relative, expected] of final) for (const side of expected.side ? [expected.side] : ['drive', 'ftp']) {
      const file = current[side].files.find(item => item.path === relative);
      if (expected.present ? !file || file.size !== expected.size || file.md5 !== expected.md5 : !!file) fail('mirror_transaction_not_converged');
    }
    for (const op of value.operations.filter(item => ['mkdir', 'rmdir'].includes(item.type))) for (const side of ['drive', 'ftp']) {
      const exists = current[side].directories.some(item => item.path === op.path);
      if (op.type === 'mkdir' ? !exists : exists) fail('mirror_transaction_not_converged');
    }
    if (value.kind === 'mirror') {
      const concurrent = planMirror(config, checkpoint.manifest, current.drive.files, current.ftp.files, current.drive.directories, current.ftp.directories, { now: now() });
      if (concurrent.conflicts.length) { report.conflicts = concurrent.conflicts; fail('mirror_concurrent_conflict'); }
    }
    const reconciled = reconcileMirrorState(config, checkpoint.manifest, current.drive.files, current.ftp.files, current.drive.directories, current.ftp.directories, value.consumed);
    const manifest = value.kind === 'approved' ? { ...reconciled, files: checkpoint.manifest.files, directories: checkpoint.manifest.directories } : reconciled;
    await setPhase('commit');
    await saveCheckpoint(manifest, value.id);
    journal = null;
  };
  const executeJournal = async value => {
    validateJournal(value, config); requirePrefix(value.operations);
    if (value.baseRevision !== checkpoint.manifest.revision) {
      if (value.completed === value.operations.length && checkpoint.lastTransactionId === value.id && checkpoint.manifest.revision === value.baseRevision + 1) {
        journal = null; return true;
      }
      fail('mirror_journal_checkpoint_conflict');
    }
    const defer = async () => {
      report.status = 'deferred-run-budget';
      report.plan.deferred.push(...value.operations.slice(value.completed).map(op => ({ ...op, reason: 'run_budget' })));
      // Replace queued rows with waiting rows while retaining verified work.
      await notify('plan', { plan: { ...report.plan, operations: [] }, scanned: false });
      return false;
    };
    for (let index = value.completed; index < value.operations.length; index++) {
      const operation = value.operations[index];
      const groupBoundary = !operation.group || index === 0 || operation.group !== value.operations[index - 1].group;
      // Finish an atomic replacement group before yielding. Every operation has
      // its own durable journal entry, so the next run can resume exactly here.
      if (groupBoundary && now() - startedAt >= JOURNAL_WORK_MILLISECONDS) return defer();
      await notify('operation-start', { operation: value.operations[index] });
      await applyOperation(value.operations[index], value);
      await notify('operation-verified', { operation: value.operations[index] });
      value = { ...value, completed: index + 1 };
      await saveJournal(value);
      await notify('journal-saved');
    }
    if (now() - startedAt >= JOURNAL_WORK_MILLISECONDS) return defer();
    await finishJournal(value);
    return true;
  };
  const executePlan = async (operations, consumed, kind) => {
    requirePrefix(operations);
    if (!operations.length && !consumed.length) return true;
    const value = { version: 1, scope: markerBody(config), id: randomUUID(), baseRevision: checkpoint.manifest.revision, completed: 0, operations, consumed, kind };
    await saveJournal(value);
    return executeJournal(value);
  };
  try {
    await notify('phase');
    const version = await run(config.rcloneBinary, ['version'], { signal: controller.signal });
    if (!/^rclone v1\.(?:7[3-9]|[89]\d|\d{3,})\./m.test(version)) fail('mirror_rclone_1_73_required');
    await setPhase('checkpoint'); checkpoint = await readCheckpoint();
    if (initialize) {
      if (checkpoint) fail('mirror_already_initialized');
      await setPhase('initialize');
      const current = await snapshot(null, { forceHashes: true });
      if (current.ftp.usedBytes + config.reserveBytes > config.quotaBytes) fail('storage_budget_exceeded');
      const byDrive = new Map(current.drive.files.filter(item => isMirrorAudioPath(item.path)).map(item => [canonical(item.path), item]));
      const byFtp = new Map(current.ftp.files.filter(item => isMirrorAudioPath(item.path)).map(item => [canonical(item.path), item]));
      const missing = [];
      for (const key of new Set([...byDrive.keys(), ...byFtp.keys()])) {
        const drive = byDrive.get(key), ftp = byFtp.get(key);
        if (drive && ftp) {
          if (drive.path !== ftp.path || drive.size !== ftp.size || drive.md5 !== ftp.md5) report.conflicts.push({ path: drive.path, reason: 'initial_versions_differ' });
        } else {
          const source = drive || ftp;
          missing.push({ type: 'copy', side: drive ? 'ftp' : 'drive', sourceSide: drive ? 'drive' : 'ftp', path: source.path, sourcePath: source.path,
            size: source.size, md5: source.md5, sourceExpected: { size: source.size, md5: source.md5, modified: source.modified, ...(drive ? { id: source.id } : {}) } });
        }
      }
      if (report.conflicts.length) { await notify('plan', { plan: { operations: [], conflicts: report.conflicts, deferred: [] } }); fail('mirror_initialize_conflict'); }
      missing.sort((a, b) => a.path.localeCompare(b.path, 'en'));
      let initializationBytes = 0;
      const selected = [], deferred = [];
      for (const op of missing) {
        if (op.size < 1 || op.size > config.maximumFileBytes || op.sourceExpected.modified <= 0 || op.sourceExpected.modified > now() - config.minimumAgeSeconds * 1000
          || selected.length >= config.maximumFilesPerRun || initializationBytes + op.size > config.maximumRunBytes) deferred.push({ path: op.path, reason: 'initialization_waiting_for_stability_or_budget' });
        else { selected.push(op); initializationBytes += op.size; }
      }
      requirePrefix(selected);
      report.plan = { operations: selected, conflicts: [], skipped: [], deferred, transferFiles: selected.length, transferBytes: initializationBytes };
      const dirs = new Map([...current.drive.directories, ...current.ftp.directories].map(item => [item.path, item]));
      const directoryPlan = [];
      for (const relative of [...dirs.keys()].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))) {
        for (const side of ['drive', 'ftp']) if (!(side === 'drive' ? current.drive.directories : current.ftp.directories).some(item => item.path === relative)) directoryPlan.push({ type: 'mkdir', side, path: relative });
      }
      await notify('plan', { plan: { ...report.plan, operations: [...directoryPlan, ...selected] } });
      for (const operation of directoryPlan) {
        await setPhase('directory');
        await notify('operation-start', { operation });
        await tools.command(operation.side, ['mkdir', tools.file(operation.side, operation.path)]);
        await notify('operation-verified', { operation });
      }
      const expectedMarker = markerBody(config);
      for (const side of ['drive', 'ftp']) {
        const marker = await tools.readText(side, MIRROR_ACCESS_MARKER, true);
        if (marker !== null && marker !== expectedMarker) fail('mirror_access_marker_mismatch');
        if (marker === null) await tools.writeText(side, MIRROR_ACCESS_MARKER, expectedMarker, { immutable: true });
      }
      await checkAccess();
      for (const op of selected) {
        await setPhase('copy');
        await notify('operation-start', { operation: op });
        await copyVerified(op.sourceSide, op.sourcePath, op.side, op.path, op.sourceExpected);
        report.copied.push({ side: op.side, path: op.path, bytes: op.size, verified: 'md5' });
        await notify('operation-verified', { operation: op });
      }
      if (deferred.length) fail('mirror_initialize_deferred');
      const [final, approved] = await Promise.all([snapshot(null, { forceHashes: true, forceHashPaths: selected.filter(op => op.side === 'ftp').map(op => op.path) }), tools.listInventory('approved')]);
      const manifest = buildMirrorBaseline(config, final.drive.files, final.ftp.files, final.drive.directories, final.ftp.directories, approved.files);
      await saveCheckpoint(manifest, 'initialize');
      report.status = 'baseline-complete'; report.initialized = true; return report;
    }
    if (!checkpoint) fail('mirror_baseline_required');
    report.initialized = true; report.checkpointRevision = checkpoint.manifest.revision;
    await setPhase('access'); await checkAccess();
    if (checkpoint.pointer.pending) {
      const pendingText = await tools.readControl(checkpoint.pointer.pending.file);
      if (digest(pendingText) !== checkpoint.pointer.pending.sha256) fail('mirror_journal_hash_mismatch');
      journal = validateJournal(parse(pendingText), config);
      if (journal.id !== checkpoint.pointer.pending.id) fail('mirror_journal_identity_mismatch');
    }
    if (journal) {
      report.resumingJournal = true;
      report.plan.operations = journal.operations.slice(journal.completed);
      report.plan.transferFiles = report.plan.operations.filter(op => op.type === 'copy').length;
      report.plan.transferBytes = report.plan.operations.filter(op => op.type === 'copy').reduce((total, op) => total + op.size, 0);
      report.plan.recoveryBytes = report.plan.operations.filter(op => ['move', 'remove'].includes(op.type)).reduce((total, op) => total + op.size, 0);
      await notify('plan', { plan: report.plan, scanned: false });
      if (!apply) { report.status = 'dry-run-complete'; return report; }
      journal = await refreshPendingRenamePaths(journal);
      if (!await executeJournal(journal)) return report;
      // A resumed transaction already owns its original run allowance. Start a new
      // intake/mirror batch on the next run instead of spending the budget twice.
      report.status = 'complete'; report.checkpointRevision = checkpoint.manifest.revision; return report;
    }
    await setPhase('inventory');
    let current = await snapshot(checkpoint.manifest);
    const approved = await tools.listInventory('approved');
    const beforeIngest = planMirror(config, checkpoint.manifest, current.drive.files, current.ftp.files, current.drive.directories, current.ftp.directories, { now: now() });
    if (beforeIngest.conflicts.length) { report.conflicts = beforeIngest.conflicts; report.plan = beforeIngest; await notify('plan', { plan: report.plan }); report.status = 'conflicts'; return report; }
    const ingest = planApprovedIngest(checkpoint.manifest, approved.files, current.drive.files, { now: now(), config });
    if (ingest.conflicts.length) { report.conflicts = ingest.conflicts; await notify('plan', { plan: { ...ingest, operations: [...beforeIngest.operations, ...ingest.operations] } }); report.status = 'conflicts'; return report; }
    requirePrefix(ingest.operations);
    const overlapping = ingest.operations.find(op => beforeIngest.operations.some(other => !['mkdir', 'rmdir'].includes(other.type) && (other.path === op.path || other.from === op.path)));
    if (overlapping) { report.conflicts = [{ path: overlapping.path, reason: 'approved_vs_mirror_change' }]; await notify('plan', { plan: { operations: [], conflicts: report.conflicts, deferred: [] } }); report.status = 'conflicts'; return report; }
    await notify('plan', { plan: { operations: [...ingest.operations, ...beforeIngest.operations], conflicts: [], deferred: [...ingest.deferred, ...beforeIngest.deferred] } });
    await setPhase('approved');
    if (apply && (ingest.operations.length || ingest.consumed.length)) {
      // Approved intake must also stop here if its journal is still pending.
      report.plan = { ...ingest, recoveryBytes: 0, deferred: [...ingest.deferred, ...beforeIngest.deferred,
        ...beforeIngest.operations.map(op => ({ ...op, reason: 'run_budget' }))] };
      if (!await executePlan(ingest.operations, ingest.consumed, 'approved')) return report;
      current = await snapshot(checkpoint.manifest);
    }
    await setPhase('planning');
    const remainingFiles = config.maximumFilesPerRun - ingest.affectedFiles;
    const remainingBytes = config.maximumRunBytes - ingest.transferBytes;
    if (!remainingFiles || !remainingBytes) {
      report.plan = { ...ingest, recoveryBytes: 0, deferred: [...ingest.deferred, { reason: 'mirror_waiting_for_run_budget' }] };
      await notify('plan', { plan: report.plan });
      report.status = apply ? 'complete' : 'dry-run-complete'; return report;
    }
    const mirrorConfig = { ...config, maximumFilesPerRun: remainingFiles || config.maximumFilesPerRun, maximumRunBytes: remainingBytes || config.maximumRunBytes, maximumFileBytes: Math.min(config.maximumFileBytes, remainingBytes || config.maximumRunBytes) };
    const plan = planMirror(mirrorConfig, checkpoint.manifest, current.drive.files, current.ftp.files, current.drive.directories, current.ftp.directories, { now: now() });
    report.plan = { ...plan, operations: [...ingest.operations, ...plan.operations], transferFiles: ingest.transferFiles + plan.transferFiles, transferBytes: ingest.transferBytes + plan.transferBytes,
      deferred: [...ingest.deferred, ...plan.deferred], skipped: [...ingest.skipped, ...plan.skipped] };
    report.conflicts = plan.conflicts;
    await notify('plan', { plan: report.plan });
    if (!apply) {
      report.plan.approvedPendingFiles = ingest.operations.length;
      report.status = plan.conflicts.length ? 'conflicts' : 'dry-run-complete'; return report;
    }
    if (plan.conflicts.length) { report.status = 'conflicts'; return report; }
    requirePrefix(plan.operations);
    if (!await executePlan(plan.operations, [], 'mirror')) return report;
    if (!plan.operations.length) {
      const reconciled = reconcileMirrorState(config, checkpoint.manifest, current.drive.files, current.ftp.files, current.drive.directories, current.ftp.directories);
      if (JSON.stringify({ ...reconciled, revision: checkpoint.manifest.revision }) !== JSON.stringify(checkpoint.manifest)) await saveCheckpoint(reconciled, 'reconcile-' + randomUUID());
    }
    report.status = 'complete'; report.checkpointRevision = checkpoint.manifest.revision; return report;
  } catch (error) {
    report.status = 'failed'; report.error = controller.signal.aborted ? 'mirror_deadline_exceeded' : safeError(error);
    report.failedPhase = MIRROR_FAILURE_PHASES.includes(phase) ? phase : 'preflight';
    report.failureClass = controller.signal.aborted ? 'timeout' : TOOL_FAILURE_CLASSES.includes(error.failureClass) ? error.failureClass : 'unknown';
    report.failurePrecondition = ['drive', 'ftp', 'approved'].includes(error.precondition?.side) && MIRROR_PRECONDITION_REASONS.includes(error.precondition?.reason)
      ? { side: error.precondition.side, reason: error.precondition.reason } : null;
    report.failureHints = Array.isArray(error.failureHints) ? TOOL_FAILURE_HINTS.filter(hint => error.failureHints.includes(hint)) : [];
    report.failureExitCode = Number.isInteger(error.failureExitCode) && error.failureExitCode >= 0 && error.failureExitCode <= 255 ? error.failureExitCode : null;
    await notify('failure');
    throw Object.assign(new Error(report.error), { report });
  } finally {
    clearTimeout(deadline); report.finishedAt = new Date(now()).toISOString();
    await notify('finished', { status: report.status });
    try { await writeFile(path.join(config.stateDirectory, 'mirror-last-run.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 }); }
    finally { await rm(lock, { recursive: true, force: true }); }
  }
}
