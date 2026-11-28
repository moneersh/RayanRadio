#!/usr/bin/env node
import { createReadStream } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, lstat, stat, mkdir, mkdtemp, rm, rename, statfs } from 'node:fs/promises';
import path from 'node:path';
import { executeTool, safeRelativePath, validateConfig, validateRemoteConfig, validateAudioProbe, TOOL_FAILURE_CLASSES, TOOL_FAILURE_HINTS, downloadTransferAllowance } from './sync.mjs';
import { verifyOfficialChain } from './check-ftps.mjs';

const fail = code => { throw new Error(code); };
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
export const LIBRARY_FAILURE_PHASES = Object.freeze(['preflight', 'version', 'inventory', 'download_from_ftp', 'download_from_drive', 'audio_probe', 'source_stat_ftp', 'source_stat_drive', 'quota_recheck', 'upload_to_ftp', 'upload_to_drive', 'verify_ftp_download', 'readback_inventory', 'verify_staged_audio', 'verify_ftp_hash', 'verify_drive_hash', 'partial_upload_support', 'complete']);
const key = value => value.normalize('NFC').toLocaleLowerCase('en-US');
const json = value => { try { return JSON.parse(value); } catch { fail('invalid_library_tool_response'); } };
const sum = values => {
  const total = values.reduce((result, value) => result + value, 0);
  if (!count(total)) fail('invalid_library_storage_total');
  return total;
};

export function validateLibraryConfig(config) {
  if (!record(config)) fail('invalid_library_config');
  const { libraryRemote, libraryFolderId, ...base } = config;
  validateConfig(base);
  if (typeof libraryRemote !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(libraryRemote)
    || [base.sourceRemote, base.destinationRemote].includes(libraryRemote)) fail('invalid_library_remote');
  if (typeof libraryFolderId !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(libraryFolderId)
    || /REPLACE|CONFIRM|EXAMPLE|TODO/i.test(libraryFolderId) || libraryFolderId === base.approvedFolderId) fail('library_folder_not_configured');
  return config;
}

/** The library remote is a separately authorized human-user connection, not the read-only service account. */
export function validateLibraryRemote(text, config) {
  const { libraryRemote, libraryFolderId, ...base } = validateLibraryConfig(config);
  const transport = validateRemoteConfig(text, base);
  const sections = new Map();
  let current;
  for (const line of text.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean || /^[#;]/.test(clean)) continue;
    const section = /^\[([A-Za-z][A-Za-z0-9_-]{0,63})\]$/.exec(clean);
    if (section) { current = new Map(); sections.set(section[1], current); continue; }
    const option = /^([a-zA-Z0-9_]+)\s*=\s*(.*)$/.exec(clean);
    if (!current || !option) fail('invalid_library_remote_config');
    current.set(option[1], option[2]);
  }
  const remote = sections.get(libraryRemote);
  if (!remote || remote.get('type') !== 'drive' || remote.get('scope') !== 'drive'
    || remote.get('root_folder_id') !== libraryFolderId
    || ['service_account_file', 'service_account_credentials', 'impersonate', 'team_drive', 'auth_url', 'token_url'].some(field => remote.get(field))) fail('authorized_library_drive_remote_required');
  const token = json(remote.get('token') || 'null');
  if (!record(token) || typeof token.refresh_token !== 'string' || !token.refresh_token
    || typeof remote.get('client_id') !== 'string' || !/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(remote.get('client_id'))
    || typeof remote.get('client_secret') !== 'string' || !remote.get('client_secret')) fail('private_library_oauth_required');
  return transport;
}

function inventory(items, { drive = false } = {}) {
  if (!Array.isArray(items) || items.length > 100_000) fail('invalid_library_inventory');
  const files = [], seen = new Set();
  for (const item of items) {
    if (item?.IsDir === true) continue;
    if (!record(item) || item.IsDir !== false || !count(item.Size)) fail('unknown_library_file_size');
    safeRelativePath(item.Path, { allowHidden: true });
    const normalized = key(item.Path);
    if (seen.has(normalized)) fail('ambiguous_library_paths');
    seen.add(normalized);
    const md5 = item.Hashes?.MD5 || item.Hashes?.md5 || '';
    if (md5 && !/^[a-fA-F0-9]{32}$/.test(md5)) fail('invalid_library_hash');
    if (drive && (typeof item.ID !== 'string' || !item.ID)) fail('invalid_library_drive_identity');
    files.push({ path: item.Path, size: item.Size, modified: Date.parse(item.ModTime), id: item.ID || '', md5: md5.toLowerCase() });
  }
  return files;
}

const eligible = value => /\.(?:mp3|aac)$/i.test(value) && !value.split('/').some(part => part.startsWith('.') || /(?:^~|\.(?:tmp|temp|partial|part|upload|incomplete|rayan-partial)(?:\.|$))/i.test(part));
const quotaFree = value => {
  if (!record(value) || !count(value.free)) fail('drive_free_space_unavailable');
  return value.free;
};

/** Copies missing paths only. Existing equal-size files without matching hashes remain explicitly unverified. */
export function planLibraryTransfers(config, driveItems, ftpItems, driveQuota, now = Date.now()) {
  validateLibraryConfig(config);
  const drive = inventory(driveItems, { drive: true }), ftp = inventory(ftpItems);
  const free = quotaFree(driveQuota), used = sum(ftp.map(file => file.size));
  const byDrive = new Map(drive.map(file => [key(file.path), file]));
  const byFtp = new Map(ftp.map(file => [key(file.path), file]));
  const candidates = [], skipped = [];
  for (const [direction, source, destination] of [['to-ftp', drive, byFtp], ['to-drive', ftp, byDrive]]) {
    for (const file of source) {
      const existing = destination.get(key(file.path));
      if (existing) {
        // Report each shared path once, rather than presenting the same conflict in both directions.
        if (direction === 'to-ftp') skipped.push({ path: file.path, reason: existing.size !== file.size || existing.md5 && file.md5 && existing.md5 !== file.md5 ? 'existing_path_conflict' : existing.md5 && file.md5 ? 'already_present' : 'existing_path_unverified' });
        continue;
      }
      if (!eligible(file.path) || file.size === 0) { skipped.push({ path: file.path, direction, reason: 'not_eligible_audio' }); continue; }
      if (!Number.isFinite(file.modified) || file.modified <= 0) { skipped.push({ path: file.path, direction, reason: 'source_modification_time_unavailable' }); continue; }
      if (file.modified > now - config.minimumAgeSeconds * 1000) { skipped.push({ path: file.path, direction, reason: 'waiting_for_stable_source' }); continue; }
      if (file.size > config.maximumFileBytes) { skipped.push({ path: file.path, direction, reason: 'file_exceeds_batch_budget' }); continue; }
      candidates.push({ ...file, direction });
    }
  }
  candidates.sort((a, b) => a.path.localeCompare(b.path, 'en') || a.direction.localeCompare(b.direction));
  const pendingToFtpBytes = sum(candidates.filter(file => file.direction === 'to-ftp').map(file => file.size));
  const pendingToDriveBytes = sum(candidates.filter(file => file.direction === 'to-drive').map(file => file.size));
  const ftpCapacityBlocked = used + pendingToFtpBytes > config.quotaBytes - config.reserveBytes;
  const driveCapacityBlocked = pendingToDriveBytes > free;
  const selected = [], deferred = [];
  let batchBytes = 0;
  for (const file of candidates) {
    if (ftpCapacityBlocked || driveCapacityBlocked || selected.length >= config.maximumFilesPerRun || batchBytes + file.size > config.maximumRunBytes) deferred.push({ path: file.path, direction: file.direction });
    else { selected.push(file); batchBytes += file.size; }
  }
  return { usedBytes: used, driveFreeBytes: free, pendingToFtpBytes, pendingToDriveBytes, pendingBytes: sum([pendingToFtpBytes, pendingToDriveBytes]), batchBytes,
    capacityBlocked: ftpCapacityBlocked || driveCapacityBlocked, ftpCapacityBlocked, driveCapacityBlocked,
    storageWarning: used + pendingToFtpBytes >= Math.max(0, config.quotaBytes - 2 * config.reserveBytes), selected, deferred, skipped };
}

async function privateFile(file) {
  const info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 || typeof process.getuid === 'function' && info.uid !== process.getuid()) fail('private_owned_file_required');
  return readFile(file, 'utf8');
}
async function md5File(file) {
  const hash = createHash('md5');
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  return hash.digest('hex');
}
const joinRemote = (remote, root, relative = '') => `${remote}:${[root, relative].filter(Boolean).join('/')}`;

/** A copy-only counterpart for the complete MediaCP library; detailed reports remain private on the runner. */
export async function runLibrarySync(config, { apply = false, run = executeTool, now = () => Date.now() } = {}) {
  validateLibraryConfig(config);
  const transport = validateLibraryRemote(await privateFile(config.rcloneConfig), config);
  if (transport.knownHostsFile) {
    const info = await stat(transport.knownHostsFile);
    if (!info.isFile() || !info.size) fail('sftp_known_hosts_required');
  }
  if (config.destinationCaFile) {
    const info = await lstat(config.destinationCaFile);
    if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o022) !== 0 || typeof process.getuid === 'function' && ![0, process.getuid()].includes(info.uid)) fail('trusted_destination_ca_file_required');
    verifyOfficialChain(await readFile(config.destinationCaFile, 'utf8'), now());
  }
  if (apply && !config.inventoryRootVerified) fail('whole_library_inventory_not_verified');
  await mkdir(config.stateDirectory, { recursive: true, mode: 0o700 });
  const stateInfo = await lstat(config.stateDirectory);
  if (!stateInfo.isDirectory() || stateInfo.isSymbolicLink() || (stateInfo.mode & 0o077) !== 0 || typeof process.getuid === 'function' && stateInfo.uid !== process.getuid()) fail('private_state_directory_required');
  const lock = path.join(config.stateDirectory, 'run.lock');
  try { await mkdir(lock, { mode: 0o700 }); } catch (error) { if (error.code === 'EEXIST') fail('another_run_or_stale_lock'); throw error; }
  const runId = randomUUID(), controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 20 * 60 * 1000);
  deadline.unref();
  const tool = (binary, args) => run(binary, args, { signal: controller.signal });
  const base = ['--config', config.rcloneConfig, '--contimeout', '20s', '--timeout', '90s', '--retries', '2', '--low-level-retries', '2', '--transfers', '1', '--checkers', '1', '--stats', '0', '--log-level', 'ERROR'];
  const rclone = args => tool(config.rcloneBinary, [...args, ...base]);
  const ftpCommand = args => rclone([...args, ...(config.destinationCaFile ? ['--ca-cert', config.destinationCaFile] : [])]);
  const driveArgs = ['--drive-root-folder-id', config.libraryFolderId, '--drive-skip-shortcuts', '--drive-skip-gdocs'];
  const driveCommand = args => rclone([...args, ...driveArgs]);
  const driveRoot = `${config.libraryRemote}:`, ftpRoot = joinRemote(config.destinationRemote, config.mediaRoot);
  const listDrive = () => driveCommand(['lsjson', driveRoot, '--recursive', '--files-only', '--hash', '--hash-type', 'MD5']).then(json);
  const listFtp = () => ftpCommand(['lsjson', ftpRoot, '--recursive', '--files-only', '--no-mimetype']).then(json);
  const driveSpace = () => driveCommand(['about', driveRoot, '--json']).then(json);
  const filePath = file => file.direction === 'to-ftp' ? `${driveRoot}${file.path}` : joinRemote(config.destinationRemote, config.mediaRoot, file.path);
  const freshSource = async file => {
    const command = file.direction === 'to-ftp' ? driveCommand : ftpCommand;
    const fresh = json(await command(['lsjson', filePath(file), '--stat', ...(file.direction === 'to-ftp' ? ['--hash', '--hash-type', 'MD5'] : ['--no-mimetype'])]));
    return inventory([{ ...fresh, Path: file.path }], { drive: file.direction === 'to-ftp' })[0];
  };
  let report = { runId, serviceId: 332, mode: apply ? 'apply' : 'dry-run', startedAt: new Date(now()).toISOString(), status: 'running', copied: [] };
  let phase = 'preflight';
  try {
    await writeFile(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, runId, startedAt: report.startedAt }), { mode: 0o600 });
    phase = 'version';
    const version = await tool(config.rcloneBinary, ['version']);
    const versionMatch = /^rclone v(\d+)\.(\d+)/m.exec(version);
    if (!versionMatch || Number(versionMatch[1]) < 1 || Number(versionMatch[1]) === 1 && Number(versionMatch[2]) < 63) fail('rclone_1_63_or_newer_required');
    phase = 'inventory';
    const [driveItems, ftpItems, quota] = await Promise.all([listDrive(), listFtp(), driveSpace()]);
    const plan = planLibraryTransfers(config, driveItems, ftpItems, quota, now());
    report = { ...report, plan, storageWarning: plan.storageWarning };
    if (plan.capacityBlocked) fail(plan.ftpCapacityBlocked ? 'storage_budget_exceeded' : 'drive_storage_budget_exceeded');
    if (!apply) { report.status = 'dry-run-complete'; return report; }
    if (plan.selected.some(file => file.direction === 'to-ftp')) {
      phase = 'partial_upload_support';
      const features = json(await ftpCommand(['backend', 'features', ftpRoot]));
      if (features.Features?.PartialUploads !== true) fail('temporary_remote_uploads_not_supported');
    }
    for (const file of plan.selected) {
      const staging = await mkdtemp(path.join(config.stateDirectory, 'library-stage-'));
      const audio = path.join(staging, `recording${path.extname(file.path).toLowerCase()}`);
      try {
        const downloadAllowance = downloadTransferAllowance(file.size);
        const disk = await statfs(staging);
        if (Number(disk.bavail) * Number(disk.bsize) < downloadAllowance + (file.direction === 'to-ftp' ? file.size : 0) + 64 * 1024 * 1024) fail('insufficient_staging_space');
        const sourceCommand = file.direction === 'to-ftp' ? driveCommand : ftpCommand;
        phase = file.direction === 'to-ftp' ? 'download_from_drive' : 'download_from_ftp';
        await sourceCommand(['copyto', filePath(file), audio, '--ignore-existing', '--immutable', '--inplace=false', '--max-transfer', `${downloadAllowance}B`, '--cutoff-mode', 'HARD', '--multi-thread-streams', '0']);
        phase = 'verify_staged_audio';
        const staged = await stat(audio);
        if (!staged.isFile() || staged.size !== file.size) fail('staged_library_source_changed');
        const stagedHash = await md5File(audio);
        if (file.md5 && stagedHash !== file.md5) fail('staged_library_source_changed');
        phase = 'audio_probe';
        const duration = validateAudioProbe(json(await tool(config.ffprobeBinary, ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', 'mp3,aac', '-show_entries', 'format=format_name,duration:stream=codec_type,codec_name:stream_disposition=attached_pic', '-of', 'json', audio])));
        phase = file.direction === 'to-ftp' ? 'source_stat_drive' : 'source_stat_ftp';
        const fresh = await freshSource(file);
        if (!fresh || fresh.size !== file.size || fresh.modified !== file.modified || file.direction === 'to-ftp' && fresh.id !== file.id || file.md5 && fresh.md5 !== file.md5) fail('library_source_changed_during_run');
        phase = 'quota_recheck';
        const [currentFtpItems, currentDriveItems, currentQuota] = await Promise.all([listFtp(), listDrive(), driveSpace()]);
        const currentFtp = inventory(currentFtpItems), currentDrive = inventory(currentDriveItems, { drive: true });
        const currentUsed = sum(currentFtp.map(item => item.size));
        const remainingFtp = plan.pendingToFtpBytes - sum(report.copied.filter(item => item.direction === 'to-ftp').map(item => item.bytes));
        const remainingDrive = plan.pendingToDriveBytes - sum(report.copied.filter(item => item.direction === 'to-drive').map(item => item.bytes));
        report.storageWarning ||= currentUsed + remainingFtp >= Math.max(0, config.quotaBytes - 2 * config.reserveBytes);
        if (currentUsed + remainingFtp + config.reserveBytes > config.quotaBytes) fail('storage_changed_during_run');
        if (quotaFree(currentQuota) < remainingDrive) fail('drive_storage_changed_during_run');
        const targetInventory = file.direction === 'to-ftp' ? currentFtp : currentDrive;
        if (targetInventory.some(existing => key(existing.path) === key(file.path))) fail('library_destination_changed_during_run');
        if (file.direction === 'to-ftp') {
          const target = joinRemote(config.destinationRemote, config.mediaRoot, file.path);
          phase = 'upload_to_ftp';
          await ftpCommand(['copyto', audio, target, '--ignore-existing', '--immutable', '--inplace=false', '--partial-suffix', '.rayan-partial']);
          phase = 'readback_inventory';
          const finalFtp = inventory(await listFtp());
          const uploaded = finalFtp.find(item => item.path === file.path);
          if (!uploaded || uploaded.size !== file.size || sum(finalFtp.map(item => item.size)) + config.reserveBytes > config.quotaBytes) fail('library_upload_verification_failed');
          const verification = path.join(staging, 'readback.audio');
          phase = 'verify_ftp_download';
          await ftpCommand(['copyto', target, verification, '--ignore-existing', '--immutable', '--inplace=false', '--max-transfer', `${downloadAllowance}B`, '--cutoff-mode', 'HARD', '--multi-thread-streams', '0']);
          phase = 'verify_ftp_hash';
          if ((await stat(verification)).size !== file.size || await md5File(verification) !== stagedHash) fail('library_upload_hash_verification_failed');
        } else {
          phase = 'upload_to_drive';
          await driveCommand(['copyto', audio, `${driveRoot}${file.path}`, '--ignore-existing', '--immutable', '--inplace=false']);
          phase = 'readback_inventory';
          const uploaded = inventory(await listDrive(), { drive: true }).find(item => item.path === file.path);
          phase = 'verify_drive_hash';
          if (!uploaded || uploaded.size !== file.size || uploaded.md5 !== stagedHash) fail('library_import_hash_verification_failed');
        }
        const copied = { path: file.path, direction: file.direction, bytes: file.size, durationSeconds: duration, verified: 'md5', at: new Date(now()).toISOString() };
        report.copied.push(copied);
        await writeFile(path.join(config.stateDirectory, 'library-audit.ndjson'), JSON.stringify({ runId, ...copied }) + '\n', { flag: 'a', mode: 0o600 });
      } finally { await rm(staging, { recursive: true, force: true }); }
    }
    phase = 'complete';
    report.status = 'complete';
    return report;
  } catch (error) {
    report.status = 'failed';
    report.error = controller.signal.aborted ? 'library_sync_deadline_exceeded' : /^[a-z0-9_]+$/.test(error.message) ? error.message : 'library_sync_failed';
    report.failedPhase = LIBRARY_FAILURE_PHASES.includes(phase) ? phase : 'preflight';
    report.failureClass = TOOL_FAILURE_CLASSES.includes(error.failureClass) ? error.failureClass : 'unknown';
    report.failureHints = Array.isArray(error.failureHints) ? TOOL_FAILURE_HINTS.filter(hint => error.failureHints.includes(hint)) : [];
    report.failureExitCode = Number.isInteger(error.failureExitCode) && error.failureExitCode >= 0 && error.failureExitCode <= 255 ? error.failureExitCode : null;
    throw Object.assign(new Error(report.error), { report });
  } finally {
    clearTimeout(deadline);
    report.finishedAt = new Date(now()).toISOString();
    try {
      const temporary = path.join(config.stateDirectory, `library-report-${runId}.json`);
      await writeFile(temporary, JSON.stringify(report, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      await rename(temporary, path.join(config.stateDirectory, 'library-last-run.json'));
    } finally { await rm(lock, { recursive: true, force: true }); }
  }
}
