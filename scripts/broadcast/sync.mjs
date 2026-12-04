#!/usr/bin/env node
import { createReadStream } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, stat, lstat, mkdir, mkdtemp, rm, rename, statfs } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyOfficialChain } from './check-ftps.mjs';

const exec = promisify(execFile);
export const MAX_STORAGE_BYTES = 10_000_000_000;
export const MIN_RESERVE_BYTES = 1_000_000_000;
export const EXPECTED_LIBRARY_ROOTS = Object.freeze(['RayanFM_Synced', 'Ziad RAHBANI', 'intro', 'ondemand']);
const allowedConfig = new Set(['version', 'serviceId', 'sourceRemote', 'approvedFolderId', 'destinationRemote', 'destinationHost', 'destinationPort', 'destinationProtocol', 'destinationCaFile', 'mediaRoot', 'destinationDirectory', 'inventoryRootVerified', 'quotaBytes', 'reserveBytes', 'minimumAgeSeconds', 'maximumFileBytes', 'maximumRunBytes', 'maximumFilesPerRun', 'rcloneConfig', 'rcloneBinary', 'ffprobeBinary', 'stateDirectory']);
const fail = (code) => { throw new Error(code); };
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const safeInteger = value => Number.isSafeInteger(value) && value >= 0;
const placeholder = value => /REPLACE|CONFIRM|EXAMPLE|TODO/i.test(value);
const key = value => value.normalize('NFC').toLocaleLowerCase('en-US');

export function safeRelativePath(value, { empty = false, absolute = false, allowHidden = false } = {}) {
  if (typeof value !== 'string' || (!value && !empty) || /[\\\u0000-\u001f\u007f]/u.test(value) || value.includes(':')) fail('unsafe_media_path');
  if (!value) return value;
  const clean = absolute && value.startsWith('/') ? value.slice(1) : value;
  if (!clean || clean.split('/').some(segment => !segment || ['.', '..'].includes(segment) || !allowHidden && segment.startsWith('.') || /[. ]$/.test(segment) || Buffer.byteLength(segment) > 255)) fail('unsafe_media_path');
  return value;
}

/** Intake may use the original wrapper or the reviewed category folders at media root. */
export function approvedDestinationDirectory(value = 'RayanFM_Synced') {
  if (value !== '' && value !== 'RayanFM_Synced') fail('invalid_destination_scope');
  return value;
}

const temporaryPath = value => value.split('/').some(part => part.startsWith('.') || /(?:^~|\.(?:tmp|temp|partial|part|upload|incomplete|rayan-partial)(?:\.|$))/i.test(part));
const scheduledCategory = /^(?:Music\/(?:General|Fairuz|Lebanese_Variety|Mountain_Heritage|Modern_Tarab|Gulf|Classic_Tarab)|Recorded_Programs\/(?:Morning_Show|Legal_Current|Sawt_Al_Suwayda|Rababah_Abu_Talal|Anqeed_Nabati_UNCONFIRMED)|Jingles\/Station_IDs|Advertisements)\/.+/;
const legacyCategory = /^(?:Music\/(?:Morning|Daytime|Evening|Night)|Recorded_Programs\/(?:Interviews|Cultural_Programs|News)|Jingles|Advertisements)\/.+/;
export function approvedMediaPath(value, { root = false } = {}) {
  safeRelativePath(value, { allowHidden: true });
  return (scheduledCategory.test(value) || !root && legacyCategory.test(value))
    && /\.(?:mp3|aac)$/i.test(value) && !temporaryPath(value);
}

export function approvedTargetPath(config, relative) {
  safeRelativePath(relative);
  const directory = approvedDestinationDirectory(config.destinationDirectory);
  return directory ? `${directory}/${relative}` : relative;
}

export function validateConfig(value) {
  if (!record(value) || Object.keys(value).some(field => !allowedConfig.has(field))) fail('invalid_sync_config');
  if (value.version !== 1 || value.serviceId !== 332) fail('wrong_broadcast_service');
  for (const field of ['sourceRemote', 'destinationRemote']) if (typeof value[field] !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value[field])) fail('invalid_remote_name');
  if (value.sourceRemote === value.destinationRemote || typeof value.approvedFolderId !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(value.approvedFolderId) || placeholder(value.approvedFolderId)) fail('approved_folder_not_configured');
  if (typeof value.destinationHost !== 'string' || !/^[a-zA-Z0-9.-]+$/.test(value.destinationHost) || placeholder(value.destinationHost)) fail('transfer_endpoint_not_verified');
  if (!['ftps', 'sftp'].includes(value.destinationProtocol) || !Number.isInteger(value.destinationPort) || value.destinationPort < 1 || value.destinationPort > 65535 || [2020, 8078].includes(value.destinationPort)) fail('secure_transfer_endpoint_required');
  if (value.destinationCaFile !== undefined && (value.destinationProtocol !== 'ftps' || typeof value.destinationCaFile !== 'string' || !path.isAbsolute(value.destinationCaFile) || /[\u0000-\u001f\u007f]/u.test(value.destinationCaFile))) fail('invalid_destination_ca_file');
  safeRelativePath(value.mediaRoot, { empty: true, absolute: true });
  if (value.destinationDirectory === undefined || typeof value.inventoryRootVerified !== 'boolean') fail('invalid_destination_scope');
  approvedDestinationDirectory(value.destinationDirectory);
  if (!safeInteger(value.quotaBytes) || value.quotaBytes > MAX_STORAGE_BYTES || !safeInteger(value.reserveBytes) || value.reserveBytes < MIN_RESERVE_BYTES || value.reserveBytes >= value.quotaBytes) fail('invalid_storage_budget');
  if (!Number.isInteger(value.minimumAgeSeconds) || value.minimumAgeSeconds < 300 || value.minimumAgeSeconds > 86400) fail('invalid_stability_window');
  if (!safeInteger(value.maximumFileBytes) || value.maximumFileBytes < 1 || !safeInteger(value.maximumRunBytes) || value.maximumRunBytes < value.maximumFileBytes || value.maximumRunBytes > value.quotaBytes - value.reserveBytes) fail('invalid_transfer_budget');
  if (!Number.isInteger(value.maximumFilesPerRun) || value.maximumFilesPerRun < 1 || value.maximumFilesPerRun > 100) fail('invalid_batch_size');
  for (const field of ['rcloneConfig', 'rcloneBinary', 'ffprobeBinary', 'stateDirectory']) if (typeof value[field] !== 'string' || !path.isAbsolute(value[field]) || /[\u0000-\u001f\u007f]/u.test(value[field])) fail('absolute_host_paths_required');
  return value;
}

function parseIni(value) {
  if (value.length > 1_048_576 || value.startsWith('RCLONE_ENCRYPT_V')) fail('use_private_unencrypted_rclone_config');
  const sections = new Map();
  let section;
  for (const line of value.split(/\r?\n/)) {
    const text = line.trim();
    if (!text || /^[#;]/.test(text)) continue;
    const header = /^\[([A-Za-z][A-Za-z0-9_-]{0,63})\]$/.exec(text);
    if (header) {
      if (sections.has(header[1])) fail('duplicate_remote_config');
      section = new Map(); sections.set(header[1], section); continue;
    }
    const option = /^([a-zA-Z0-9_]+)\s*=\s*(.*)$/.exec(text);
    if (!section || !option || section.has(option[1])) fail('invalid_remote_config');
    section.set(option[1], option[2]);
  }
  return sections;
}
const truthy = value => /^(?:true|1|yes)$/i.test(value || '');

/** Read secrets only to validate transport; never return or print credential values. */
export function validateRemoteConfig(text, config) {
  const sections = parseIni(text);
  const source = sections.get(config.sourceRemote), destination = sections.get(config.destinationRemote);
  if (source?.get('type') !== 'drive' || source.get('scope') !== 'drive.readonly' || source.get('root_folder_id') !== config.approvedFolderId) fail('read_only_approved_drive_remote_required');
  if (!destination || destination.get('host')?.toLowerCase() !== config.destinationHost.toLowerCase() || Number(destination.get('port')) !== config.destinationPort) fail('remote_endpoint_mismatch');
  if (config.destinationProtocol === 'ftps') {
    if (destination.get('type') !== 'ftp' || !truthy(destination.get('explicit_tls')) || truthy(destination.get('tls')) || truthy(destination.get('no_check_certificate')) || truthy(destination.get('no_check_cert'))) fail('verified_explicit_ftps_required');
  } else {
    if (destination.get('type') !== 'sftp' || destination.get('ssh') || truthy(destination.get('pin_host_key')) || destination.get('shell_type') !== 'none') fail('verified_sftp_required');
    const hosts = destination.get('known_hosts_file');
    if (!hosts || !path.isAbsolute(hosts) || hosts === 'none' || hosts.includes('$')) fail('sftp_known_hosts_required');
    return { knownHostsFile: hosts };
  }
  return {};
}

function inventory(items, { source = false } = {}) {
  if (!Array.isArray(items) || items.length > 100_000) fail('invalid_remote_inventory');
  return items.filter(item => item.IsDir !== true).map(item => {
    if (!record(item) || item.IsDir !== false || !safeInteger(item.Size)) fail('unknown_remote_file_size');
    safeRelativePath(item.Path, { allowHidden: true });
    const md5 = item.Hashes?.MD5 || item.Hashes?.md5 || '';
    if (md5 && !/^[a-fA-F0-9]{32}$/.test(md5)) fail('invalid_remote_hash');
    const modified = Date.parse(item.ModTime);
    if (source && (!Number.isFinite(modified) || typeof item.ID !== 'string' || !item.ID)) fail('invalid_source_identity');
    return { path: item.Path, size: item.Size, modified, id: item.ID || '', md5: md5.toLowerCase() };
  });
}

export function storageUsage(items) {
  let used = 0;
  const files = inventory(items);
  for (const file of files) { used += file.size; if (!safeInteger(used)) fail('invalid_remote_storage_total'); }
  return { used, files };
}

/** Preserve only aggregate counts and presence of already-known library roots. */
export function libraryInventoryEvidence(rootDirectories, files) {
  if (!Array.isArray(rootDirectories) || rootDirectories.length > 100_000) fail('invalid_library_root_inventory');
  const directories = new Set();
  for (const item of rootDirectories) {
    if (!record(item) || item.IsDir !== true) fail('invalid_library_root_inventory');
    safeRelativePath(item.Path, { allowHidden: true });
    if (item.Path.includes('/') || directories.has(key(item.Path))) fail('invalid_library_root_inventory');
    directories.add(key(item.Path));
  }
  return {
    fileCount: storageUsage(files).files.length,
    rootDirectoryCount: directories.size,
    expectedRootsPresent: Object.fromEntries(EXPECTED_LIBRARY_ROOTS.map(name => [name, directories.has(key(name))])),
  };
}
export function planTransfers(config, sourceItems, destinationItems, now = Date.now()) {
  validateConfig(config);
  const { used, files } = storageUsage(destinationItems);
  const destination = new Map();
  for (const file of files) {
    const normalized = key(file.path);
    if (destination.has(normalized)) fail('ambiguous_destination_paths');
    destination.set(normalized, file);
  }
  const sources = inventory(sourceItems, { source: true });
  const seen = new Set(), candidates = [], skipped = [];
  for (const file of sources) {
    if (seen.has(key(file.path))) fail('ambiguous_drive_paths');
    seen.add(key(file.path));
    if (!approvedMediaPath(file.path, { root: config.destinationDirectory === '' }) || file.size === 0) { skipped.push({ path: file.path, reason: 'not_eligible_audio' }); continue; }
    if (file.modified > now - config.minimumAgeSeconds * 1000) { skipped.push({ path: file.path, reason: 'waiting_for_stable_source' }); continue; }
    if (file.size > config.maximumFileBytes) { skipped.push({ path: file.path, reason: 'file_exceeds_batch_budget' }); continue; }
    const target = approvedTargetPath(config, file.path);
    const existing = destination.get(key(target));
    if (existing) {
      skipped.push({ path: file.path, reason: existing.size !== file.size || existing.md5 && file.md5 && existing.md5 !== file.md5 ? 'existing_path_conflict' : existing.md5 && file.md5 ? 'already_present' : 'existing_path_unverified' });
      continue;
    }
    candidates.push({ ...file, target });
  }
  candidates.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const pendingBytes = candidates.reduce((total, file) => total + file.size, 0);
  if (!safeInteger(pendingBytes)) fail('invalid_transfer_total');
  const usable = config.quotaBytes - config.reserveBytes;
  const capacityBlocked = used + pendingBytes > usable;
  const storageWarningThresholdBytes = Math.max(0, config.quotaBytes - 2 * config.reserveBytes);
  const storageWarning = used + pendingBytes >= storageWarningThresholdBytes;
  const selected = [], deferred = [];
  let batchBytes = 0;
  for (const file of candidates) {
    if (capacityBlocked || selected.length >= config.maximumFilesPerRun || batchBytes + file.size > config.maximumRunBytes) deferred.push(file.path);
    else { selected.push(file); batchBytes += file.size; }
  }
  return { usedBytes: used, quotaBytes: config.quotaBytes, reserveBytes: config.reserveBytes, pendingBytes, batchBytes, capacityBlocked, storageWarning, storageWarningThresholdBytes, selected, deferred, skipped };
}

export function validateAudioProbe(value) {
  const duration = Number(value?.format?.duration);
  const formats = value?.format?.format_name?.split(',') || [];
  const streams = value?.streams;
  if (!formats.some(format => ['mp3', 'aac'].includes(format)) || !Number.isFinite(duration) || duration <= 0 || duration > 86400 || !Array.isArray(streams) || !streams.length) fail('invalid_audio_recording');
  if (!streams.some(stream => stream.codec_type === 'audio' && ['mp3', 'aac'].includes(stream.codec_name)) || streams.some(stream => stream.codec_type === 'audio' ? !['mp3', 'aac'].includes(stream.codec_name) : stream.codec_type !== 'video' || stream.disposition?.attached_pic !== 1)) fail('invalid_audio_streams');
  return duration;
}

/** Rclone accounts retry/reread bytes; this bounds network reads, not accepted media size. */
export function downloadTransferAllowance(expectedBytes) {
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes <= 0) fail('invalid_download_size');
  const allowance = expectedBytes * 4 + 16 * 1024 * 1024;
  if (!Number.isSafeInteger(allowance)) fail('invalid_download_allowance');
  return allowance;
}

const joinRemote = (remote, root, relative = '') => `${remote}:${[root, relative].filter(Boolean).join('/')}`;
const safeEnv = () => Object.fromEntries(['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR'].filter(name => process.env[name]).map(name => [name, process.env[name]]));
export const TOOL_FAILURE_CLASSES = Object.freeze(['authentication', 'authorization', 'not_found', 'tls', 'timeout', 'connection', 'transfer_limit', 'quota', 'invalid_response', 'unknown']);
export const TOOL_FAILURE_HINTS = Object.freeze(['max_transfer', 'duration_limit', 'size_mismatch', 'hash_mismatch', 'source_open', 'unsupported_operation', 'invalid_path', 'ftp_server_busy', 'ftp_data_connection', 'ftp_permission', 'unexpected_eof', 'connection_limit', 'local_io']);
const failureHintPatterns = [
  /max.transfer|transfer limit reached/i, /max.duration|duration limit/i, /sizes differ|size mismatch/i,
  /hashes differ|hash mismatch|checksum mismatch/i, /open source object|failed to open|open: /i,
  /not supported|unsupported|not implemented/i, /invalid (?:path|argument|file name)|name too long/i,
  /\b421\b|server busy/i, /\b(?:425|426)\b|data connection/i, /\b(?:530|532|550|553)\b/i,
  /unexpected eof/i, /too many connections|connection limit/i, /input.output error|read.only file system|disk full/i,
];
export function toolFailureHints(error) {
  const details = typeof error?.stderr === 'string' ? error.stderr.slice(0, 65_536) : '';
  return TOOL_FAILURE_HINTS.filter((_, index) => failureHintPatterns[index].test(details));
}
/** Provider details remain private; retain only a fixed diagnostic category. */
export function toolFailureClass(error) {
  const details = typeof error?.stderr === 'string' ? error.stderr.slice(0, 65_536).toLowerCase() : '';
  if (/max.transfer|transfer limit reached/.test(details) || error?.code === 8) return 'transfer_limit';
  if (/x509|certificate|tls handshake|ssl handshake|unknown authority/.test(details)) return 'tls';
  if (/login incorrect|authentication failed|invalid_grant|invalid credentials|530 |unauthenticated/.test(details)) return 'authentication';
  if (/permission denied|access denied|insufficientpermissions|insufficient permissions|403 forbidden/.test(details)) return 'authorization';
  if (/quota|no space left|storage limit|storagequotaexceeded/.test(details)) return 'quota';
  if (/not found|does not exist|no such file|couldn't find|could not find|550 /.test(details)) return 'not_found';
  if (/timeout|timed out|deadline exceeded/.test(details) || error?.killed === true) return 'timeout';
  if (/connection refused|connection reset|connection closed|broken pipe|network is unreachable|no route to host|unexpected eof|425 |426 /.test(details)) return 'connection';
  if (/invalid response|failed to parse|malformed|invalid character|corrupted on transfer|sizes differ|hashes differ/.test(details)) return 'invalid_response';
  if ([3, 4].includes(error?.code)) return 'not_found';
  return 'unknown';
}
export async function executeTool(binary, args, { signal } = {}) {
  try {
    const result = await exec(binary, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 1_800_000, killSignal: 'SIGTERM', signal, env: safeEnv() });
    return result.stdout;
  } catch (error) {
    throw Object.assign(new Error(path.basename(binary) === 'ffprobe' ? 'audio_probe_failed' : 'rclone_command_failed'), {
      failureClass: toolFailureClass(error),
      failureHints: toolFailureHints(error),
      failureExitCode: Number.isInteger(error?.code) && error.code >= 0 && error.code <= 255 ? error.code : null,
    });
  }
}
async function privateFile(file) {
  const info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 || typeof process.getuid === 'function' && info.uid !== process.getuid()) fail('private_owned_file_required');
  return readFile(file, 'utf8');
}
const parseJson = value => { try { return JSON.parse(value); } catch { fail('invalid_tool_response'); } };

export async function runSync(config, { apply = false, run = executeTool, now = () => Date.now() } = {}) {
  validateConfig(config);
  const remoteOptions = validateRemoteConfig(await privateFile(config.rcloneConfig), config);
  if (remoteOptions.knownHostsFile) {
    const hosts = await stat(remoteOptions.knownHostsFile);
    if (!hosts.isFile() || !hosts.size) fail('sftp_known_hosts_required');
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
  const runId = randomUUID();
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 20 * 60 * 1000);
  deadline.unref();
  const tool = (binary, args) => run(binary, args, { signal: controller.signal });
  let report = { runId, startedAt: new Date(now()).toISOString(), mode: apply ? 'apply' : 'dry-run', serviceId: 332, uploaded: [], status: 'running' };
  const base = ['--config', config.rcloneConfig, '--contimeout', '20s', '--retries', '2', '--low-level-retries', '2', '--transfers', '1', '--checkers', '1', '--stats', '0', '--log-level', 'ERROR'];
  const rclone = args => tool(config.rcloneBinary, [...args, ...base]);
  // --ca-cert replaces Rclone's trust roots. Scope the supplemental chain to
  // destination-only processes so Google Drive keeps its ordinary system trust.
  const rcloneDestination = args => rclone([...args, ...(config.destinationCaFile ? ['--ca-cert', config.destinationCaFile] : [])]);
  const driveArgs = ['--drive-root-folder-id', config.approvedFolderId, '--drive-skip-shortcuts', '--drive-skip-gdocs'];
  const sourceRemote = `${config.sourceRemote}:`;
  const destinationRoot = joinRemote(config.destinationRemote, config.mediaRoot);
  const listDestination = async () => parseJson(await rcloneDestination(['lsjson', destinationRoot, '--recursive', '--files-only', '--no-mimetype']));
  try {
    await writeFile(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, runId, startedAt: report.startedAt }), { mode: 0o600 });
    const version = await tool(config.rcloneBinary, ['version']);
    const match = /^rclone v(\d+)\.(\d+)/m.exec(version);
    if (!match || Number(match[1]) < 1 || Number(match[1]) === 1 && Number(match[2]) < 63) fail('rclone_1_63_or_newer_required');
    const [source, destination, rootDirectories] = await Promise.all([
      rclone(['lsjson', sourceRemote, '--recursive', '--files-only', '--hash', '--hash-type', 'MD5', ...driveArgs]).then(parseJson),
      listDestination(),
      rcloneDestination(['lsjson', destinationRoot, '--dirs-only', '--no-mimetype']).then(parseJson),
    ]);
    const plan = planTransfers(config, source, destination, now());
    const libraryInventory = libraryInventoryEvidence(rootDirectories, destination);
    report = { ...report, plan, libraryInventory, storageWarning: plan.storageWarning, inventoryRootVerified: config.inventoryRootVerified };
    if (plan.capacityBlocked) fail('storage_budget_exceeded');
    if (!apply) { report.status = 'dry-run-complete'; return report; }
    if (plan.selected.length) {
      const features = parseJson(await rcloneDestination(['backend', 'features', destinationRoot]));
      if (features.Features?.PartialUploads !== true) fail('temporary_remote_uploads_not_supported');
    }
    for (const file of plan.selected) {
      const staging = await mkdtemp(path.join(config.stateDirectory, 'stage-'));
      const audio = path.join(staging, `recording${path.extname(file.path).toLowerCase()}`);
      try {
        const disk = await statfs(staging);
        const downloadAllowance = downloadTransferAllowance(file.size);
        if (Number(disk.bavail) * Number(disk.bsize) < downloadAllowance + 64 * 1024 * 1024) fail('insufficient_staging_space');
        await rclone(['copyto', `${sourceRemote}${file.path}`, audio, '--ignore-existing', '--immutable', '--inplace=false', '--max-transfer', `${downloadAllowance}B`, '--cutoff-mode', 'HARD', '--multi-thread-streams', '0', ...driveArgs]);
        const staged = await stat(audio);
        if (!staged.isFile() || staged.size !== file.size) fail('staged_source_changed');
        if (file.md5) {
          const hash = createHash('md5');
          for await (const bytes of createReadStream(audio)) hash.update(bytes);
          if (hash.digest('hex') !== file.md5) fail('staged_source_changed');
        }
        const duration = validateAudioProbe(parseJson(await tool(config.ffprobeBinary, ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', 'mp3,aac', '-show_entries', 'format=format_name,duration:stream=codec_type,codec_name:stream_disposition=attached_pic', '-of', 'json', audio])));
        const fresh = inventory([parseJson(await rclone(['lsjson', `${sourceRemote}${file.path}`, '--stat', '--hash', '--hash-type', 'MD5', ...driveArgs]))], { source: true })[0];
        if (!fresh || fresh.id !== file.id || fresh.size !== file.size || fresh.modified !== file.modified || file.md5 && fresh.md5 !== file.md5) fail('source_changed_during_run');
        const current = storageUsage(await listDestination());
        const remainingBytes = plan.pendingBytes - report.uploaded.reduce((total, uploaded) => total + uploaded.bytes, 0);
        report.storageWarning ||= current.used + remainingBytes >= plan.storageWarningThresholdBytes;
        if (current.files.some(existing => key(existing.path) === key(file.target))) fail('destination_changed_during_run');
        if (current.used + file.size + config.reserveBytes > config.quotaBytes) fail('storage_changed_during_run');
        await rcloneDestination(['copyto', audio, joinRemote(config.destinationRemote, config.mediaRoot, file.target), '--ignore-existing', '--immutable', '--inplace=false', '--partial-suffix', '.rayan-partial']);
        const final = storageUsage(await listDestination());
        report.storageWarning ||= final.used + remainingBytes - file.size >= plan.storageWarningThresholdBytes;
        const uploaded = final.files.find(existing => existing.path === file.target);
        if (!uploaded || uploaded.size !== file.size || final.used + config.reserveBytes > config.quotaBytes) fail('uploaded_file_or_capacity_verification_failed');
        report.uploaded.push({ path: file.path, bytes: file.size, durationSeconds: duration, verified: 'size', at: new Date(now()).toISOString() });
        await writeFile(path.join(config.stateDirectory, 'audit.ndjson'), JSON.stringify({ runId, ...report.uploaded.at(-1) }) + '\n', { flag: 'a', mode: 0o600 });
      } finally { await rm(staging, { recursive: true, force: true }); }
    }
    report.status = 'complete';
    return report;
  } catch (error) {
    report.status = 'failed';
    report.error = controller.signal.aborted ? 'sync_deadline_exceeded' : /^[a-z0-9_]+$/.test(error.message) ? error.message : 'sync_failed';
    throw Object.assign(new Error(report.error), { report });
  } finally {
    clearTimeout(deadline);
    report.finishedAt = new Date(now()).toISOString();
    const temporary = path.join(config.stateDirectory, `report-${runId}.json`);
    try {
      await writeFile(temporary, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
      await rename(temporary, path.join(config.stateDirectory, 'last-run.json'));
    } finally { await rm(lock, { recursive: true, force: true }); }
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || !args.length) {
    console.log('Usage: node scripts/broadcast/sync.mjs --config /etc/rayan-broadcast/sync.json [--apply]\nWithout --apply, only reads remote inventories and writes a local plan. No media is uploaded.');
    return;
  }
  const index = args.indexOf('--config');
  if (index < 0 || !args[index + 1] || args.some((arg, i) => i !== index + 1 && !['--config', '--apply'].includes(arg)) || args.filter(arg => arg === '--config').length !== 1 || args.filter(arg => arg === '--apply').length > 1) fail('invalid_cli_arguments');
  const config = parseJson(await readFile(path.resolve(args[index + 1]), 'utf8'));
  const report = await runSync(config, { apply: args.includes('--apply') });
  console.log(JSON.stringify({ status: report.status, uploadedFiles: report.uploaded.length, usedBytes: report.plan.usedBytes, pendingBytes: report.plan.pendingBytes, storageWarning: report.storageWarning, plannedFiles: report.plan.selected.length, deferredFiles: report.plan.deferred.length, report: path.join(config.stateDirectory, 'last-run.json') }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(JSON.stringify({ status: 'failed', error: /^[a-z0-9_]+$/.test(error.message) ? error.message : 'sync_failed' })); process.exitCode = 1; });
}
