// Pure, checkpoint-based planning. This module never runs tools or changes files.
import { safeRelativePath, approvedDestinationDirectory, approvedMediaPath, approvedTargetPath } from './sync.mjs';

const fail = code => { throw new Error(code); };
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const identity = value => typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\u0000-\u001f\u007f]/u.test(value);
const hash = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const key = value => value.normalize('NFC').toLocaleLowerCase('en-US');
const under = (value, directory) => value === directory || value.startsWith(directory + '/');
const same = (a, b) => !!a && !!b && a.size === b.size && a.md5 === b.md5;
const compare = (a, b) => a.path.localeCompare(b.path, 'en');

export function isMirrorAudioPath(value) {
  safeRelativePath(value, { allowHidden: true });
  return /\.(?:mp3|aac)$/i.test(value) && !value.split('/').some(part => part.startsWith('.')
    || /(?:^~|\.(?:tmp|temp|partial|part|upload|incomplete|rayan-partial)(?:\.|$))/i.test(part));
}

function managedDirectory(value) {
  safeRelativePath(value, { allowHidden: true });
  return !value.split('/').some(part => part.startsWith('.') || /(?:^~|\.(?:tmp|temp|partial|part|upload|incomplete|rayan-partial)(?:\.|$))/i.test(part));
}

function normalizeFiles(items, { drive = false } = {}) {
  if (!Array.isArray(items) || items.length > 100_000) fail('invalid_mirror_inventory');
  const map = new Map(), ids = new Set(), unmanaged = [];
  for (const item of items) {
    if (!record(item) || typeof item.path !== 'string' || !integer(item.size)) fail('invalid_mirror_inventory');
    safeRelativePath(item.path, { allowHidden: true });
    if (!isMirrorAudioPath(item.path)) { unmanaged.push(item.path); continue; }
    if (!hash(item.md5) || !Number.isFinite(item.modified) || item.modified < 0 || drive && !identity(item.id)) fail('mirror_verified_inventory_required');
    const normalized = key(item.path);
    if (map.has(normalized) || drive && ids.has(item.id)) fail('ambiguous_mirror_inventory');
    if (drive) ids.add(item.id);
    map.set(normalized, { path: item.path, size: item.size, md5: item.md5, id: item.id || '', modified: item.modified });
  }
  return { map, unmanaged };
}

function normalizeDirs(items, files) {
  if (!Array.isArray(items) || items.length > 100_000) fail('invalid_mirror_directories');
  const map = new Map();
  for (const item of items) {
    if (!record(item) || typeof item.path !== 'string') fail('invalid_mirror_directories');
    if (!managedDirectory(item.path)) continue;
    const normalized = key(item.path);
    if (map.has(normalized)) fail('ambiguous_mirror_directories');
    if (item.id !== undefined && item.id !== '' && !identity(item.id)) fail('invalid_mirror_directory_identity');
    map.set(normalized, { path: item.path, id: item.id || '' });
  }
  for (const file of files.values()) {
    const parts = file.path.split('/');
    for (let index = 1; index < parts.length; index++) {
      const parent = parts.slice(0, index).join('/'), normalized = key(parent);
      if (files.has(normalized)) fail('mirror_file_directory_collision');
      if (!map.has(normalized)) map.set(normalized, { path: parent, id: '' });
      else if (map.get(normalized).path !== parent) fail('ambiguous_mirror_directories');
    }
    if (map.has(key(file.path))) fail('mirror_file_directory_collision');
  }
  return map;
}

function settings(config) {
  if (!record(config) || config.serviceId !== 332 || typeof config.libraryFolderId !== 'string'
    || !/^[A-Za-z0-9_-]{10,200}$/.test(config.libraryFolderId)) fail('invalid_mirror_config');
  safeRelativePath(config.mediaRoot, { empty: true, absolute: true });
  approvedDestinationDirectory(config.destinationDirectory);
  for (const field of ['minimumAgeSeconds', 'maximumFileBytes', 'maximumRunBytes', 'maximumFilesPerRun']) if (!integer(config[field]) || !config[field]) fail('invalid_mirror_budget');
  if (config.minimumAgeSeconds < 300 || config.maximumFileBytes > config.maximumRunBytes || config.maximumFilesPerRun > 100) fail('invalid_mirror_budget');
  return config;
}

function normalized(config, driveFiles, ftpFiles, driveDirs, ftpDirs) {
  settings(config);
  const drive = normalizeFiles(driveFiles, { drive: true }), ftp = normalizeFiles(ftpFiles);
  return { drive: drive.map, ftp: ftp.map, driveUnmanaged: drive.unmanaged, ftpUnmanaged: ftp.unmanaged,
    driveDirs: normalizeDirs(driveDirs, drive.map), ftpDirs: normalizeDirs(ftpDirs, ftp.map) };
}

function ledger(items) {
  if (!Array.isArray(items) || items.length > 100_000) fail('invalid_approved_ledger');
  const ids = new Set();
  for (const item of items) {
    if (!record(item) || !identity(item.id) || !hash(item.md5) || !isMirrorAudioPath(item.path) || ids.has(item.id)) fail('invalid_approved_ledger');
    ids.add(item.id);
  }
  return items.map(item => ({ id: item.id, path: item.path, md5: item.md5 }));
}

export function validateMirrorState(state, config) {
  if (!record(state) || state.version !== 1 || state.serviceId !== 332 || !integer(state.revision) || state.revision < 1
    || typeof state.libraryFolderId !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(state.libraryFolderId)) fail('invalid_mirror_state');
  safeRelativePath(state.mediaRoot, { empty: true, absolute: true });
  if (config && (state.libraryFolderId !== settings(config).libraryFolderId || state.mediaRoot !== config.mediaRoot)) fail('mirror_state_scope_mismatch');
  if (state.pending !== undefined && state.pending !== null) fail('mirror_pending_transaction_requires_recovery');
  if (!Array.isArray(state.files) || state.files.length > 100_000 || !Array.isArray(state.directories) || state.directories.length > 100_000) fail('invalid_mirror_state');
  const paths = new Set(), ids = new Set(), directories = new Set();
  for (const file of state.files) {
    if (!record(file) || !isMirrorAudioPath(file.path) || !integer(file.size) || !hash(file.md5) || !identity(file.driveId)
      || !Number.isFinite(file.driveModTime) || file.driveModTime < 0 || !Number.isFinite(file.ftpModTime) || file.ftpModTime < 0
      || paths.has(key(file.path)) || ids.has(file.driveId)) fail('invalid_mirror_state');
    paths.add(key(file.path)); ids.add(file.driveId);
  }
  for (const directory of state.directories) {
    if (!record(directory) || !managedDirectory(directory.path) || directories.has(key(directory.path)) || paths.has(key(directory.path))
      || directory.driveId !== undefined && directory.driveId !== '' && !identity(directory.driveId)) fail('invalid_mirror_state');
    directories.add(key(directory.path));
  }
  ledger(state.approved);
  return state;
}

function stateFiles(inventory) {
  const result = [];
  for (const [normalized, drive] of inventory.drive) {
    const ftp = inventory.ftp.get(normalized);
    if (same(drive, ftp) && drive.path === ftp.path) result.push({ path: drive.path, size: drive.size, md5: drive.md5, driveId: drive.id, driveModTime: drive.modified, ftpModTime: ftp.modified });
  }
  return result.sort(compare);
}

function stateDirs(inventory) {
  return [...inventory.driveDirs].filter(([normalized, drive]) => inventory.ftpDirs.get(normalized)?.path === drive.path)
    .map(([, drive]) => ({ path: drive.path, driveId: drive.id })).sort(compare);
}

export function buildMirrorBaseline(config, driveFiles, ftpFiles, driveDirs = [], ftpDirs = [], approvedItems = []) {
  const current = normalized(config, driveFiles, ftpFiles, driveDirs, ftpDirs);
  const files = stateFiles(current), directories = stateDirs(current);
  if (files.length !== current.drive.size || files.length !== current.ftp.size || directories.length !== current.driveDirs.size || directories.length !== current.ftpDirs.size) fail('mirror_baseline_not_equal');
  const state = { version: 1, serviceId: 332, libraryFolderId: config.libraryFolderId, mediaRoot: config.mediaRoot, revision: 1, files, directories, approved: [] };
  // Cutover cannot infer which older Approved items were already published and
  // then renamed or retired. Consume every existing eligible ID without writing
  // its original; operators can explicitly resubmit a new copy after cutover.
  const approved = normalizeFiles(approvedItems, { drive: true }).map;
  for (const file of approved.values()) {
    if (approvedPath(file.path)) state.approved.push({ id: file.id, path: file.path, md5: file.md5 });
  }
  return validateMirrorState(state, config);
}

export function reconcileMirrorState(config, state, driveFiles, ftpFiles, driveDirs = [], ftpDirs = [], approvedConsumed = []) {
  validateMirrorState(state, config);
  const current = normalized(config, driveFiles, ftpFiles, driveDirs, ftpDirs);
  const files = new Map(state.files.map(file => [key(file.path), { ...file }]));
  for (const [normalized] of files) if (!current.drive.has(normalized) && !current.ftp.has(normalized)) files.delete(normalized);
  for (const file of stateFiles(current)) files.set(key(file.path), file);
  const directories = new Map(state.directories.map(directory => [key(directory.path), { ...directory }]));
  for (const [normalized] of directories) if (!current.driveDirs.has(normalized) && !current.ftpDirs.has(normalized)) directories.delete(normalized);
  for (const directory of stateDirs(current)) directories.set(key(directory.path), directory);
  const approved = new Map(ledger(state.approved).map(item => [item.id, item]));
  for (const item of ledger(approvedConsumed)) {
    const existing = approved.get(item.id);
    if (existing && (existing.path !== item.path || existing.md5 !== item.md5)) fail('approved_ledger_identity_conflict');
    approved.set(item.id, item);
  }
  return validateMirrorState({ ...state, revision: state.revision + 1, files: [...files.values()].sort(compare), directories: [...directories.values()].sort(compare), approved: [...approved.values()] }, config);
}

const expected = file => ({ size: file.size, md5: file.md5, ...(file.id ? { id: file.id } : {}), modified: file.modified });
const oldExpected = (file, side) => ({ size: file.size, md5: file.md5, ...(side === 'drive' ? { id: file.driveId } : {}), modified: side === 'drive' ? file.driveModTime : file.ftpModTime });
const ready = (file, config, now) => file.size === 0 ? 'empty_audio' : file.modified <= 0 ? 'source_modification_time_unavailable'
  : file.modified > now - config.minimumAgeSeconds * 1000 ? 'waiting_for_stable_source' : file.size > config.maximumFileBytes ? 'file_exceeds_batch_budget' : null;
const approvedPath = (value, config) => approvedMediaPath(value, { root: config?.destinationDirectory === '' }) && isMirrorAudioPath(value);

/** Plan against the last committed common tree, never infer deletions without a baseline. */
export function planMirror(config, state, driveFiles, ftpFiles, driveDirs = [], ftpDirs = [], { now = Date.now() } = {}) {
  validateMirrorState(state, config);
  if (!Number.isFinite(now)) fail('invalid_mirror_time');
  const current = normalized(config, driveFiles, ftpFiles, driveDirs, ftpDirs);
  const baseline = new Map(state.files.map(file => [key(file.path), file]));
  const conflicts = [], deferred = [], skipped = [], groups = [], handled = new Set(), blocked = new Set();
  let sequence = 0;
  const conflict = (path, reason) => { if (!conflicts.some(item => item.path === path && item.reason === reason)) conflicts.push({ path, reason }); blocked.add(key(path)); };
  const group = (operations, action, transferBytes = 0, fileCount = 1) => {
    const id = `group-${++sequence}`;
    groups.push({ id, action, transferBytes, fileCount, operations: operations.map(operation => ({ ...operation, group: id, action })) });
  };
  const copy = (source, sourceSide, path = source.path) => ({ type: 'copy', side: sourceSide === 'drive' ? 'ftp' : 'drive', path, sourceSide, sourcePath: source.path, size: source.size, md5: source.md5, sourceExpected: expected(source) });
  const remove = (file, side, intent = {}) => ({ type: 'remove', side, path: file.path, size: file.size, md5: file.md5,
    expected: current[side].has(key(file.path)) ? expected(current[side].get(key(file.path))) : oldExpected(file, side),
    sourceAbsent: { side: side === 'drive' ? 'ftp' : 'drive', path: file.path, exact: true }, ...intent });
  const sourceIntent = (source, side) => ({ sourceSide: side, sourcePath: source.path, sourceExpected: expected(source) });
  const deferSource = file => { const reason = ready(file, config, now); if (reason) deferred.push({ path: file.path, reason }); return !!reason; };
  const changedDescendant = (directory, side) => [...current[side].values()].some(file => under(file.path, directory) && (!baseline.has(key(file.path)) || !same(file, baseline.get(key(file.path)))));

  for (const old of state.directories) {
    const normalized = key(old.path), d = current.driveDirs.get(normalized), f = current.ftpDirs.get(normalized);
    if (!d && f && changedDescendant(old.path, 'ftp') || d && !f && changedDescendant(old.path, 'drive')) conflict(old.path, 'directory_delete_vs_new_content');
    if (d && f ? d.path !== f.path : d && d.path !== old.path || f && f.path !== old.path) conflict(old.path, 'case_only_rename_requires_review');
  }
  for (const normalized of new Set([...baseline.keys(), ...current.drive.keys(), ...current.ftp.keys()])) {
    const old = baseline.get(normalized), d = current.drive.get(normalized), f = current.ftp.get(normalized);
    if (old && d && f && d.path !== f.path && d.path.split('/').slice(0, -1).join('/') === f.path.split('/').slice(0, -1).join('/')) {
      const sourceSide = d.path !== old.path && f.path === old.path ? 'drive' : f.path !== old.path && d.path === old.path ? 'ftp' : null;
      const source = sourceSide === 'drive' ? d : f, target = sourceSide === 'drive' ? f : d, side = sourceSide === 'drive' ? 'ftp' : 'drive';
      if (sourceSide && same(target, old)) {
        if (!deferSource(source)) {
          if (same(source, old)) group([{ type: 'move', side, from: target.path, path: source.path, size: source.size, md5: source.md5, expected: expected(target), ...sourceIntent(source, sourceSide), sourceAbsent: { side: sourceSide, path: target.path, exact: true }, caseOnly: true }], 'rename');
          else group([remove(old, side, sourceIntent(source, sourceSide)), copy(source, sourceSide)], 'rename', source.size);
        }
        handled.add(normalized); continue;
      }
    }
    if (d && f ? d.path !== f.path : old && (d && d.path !== old.path || f && f.path !== old.path)) conflict(old?.path || d?.path || f.path, 'case_only_rename_requires_review');
  }
  const blockedPath = path => [...blocked].some(prefix => under(key(path), prefix));

  // If the original path disappeared on both sides, a rename is not an ordinary
  // addition when the other side concurrently deleted or renamed that same item.
  for (const old of state.files) {
    if (current.drive.has(key(old.path)) || current.ftp.has(key(old.path)) || blockedPath(old.path)) continue;
    const movedDrive = [...current.drive.values()].find(file => file.id === old.driveId);
    const movedFtp = [...current.ftp.values()].filter(file => !baseline.has(key(file.path)) && same(file, old));
    if (movedDrive && same(current.ftp.get(key(movedDrive.path)), movedDrive)) continue;
    if (movedDrive && movedFtp.length === 1 && movedFtp[0].path !== movedDrive.path) {
      for (const path of [old.path, movedDrive.path, movedFtp[0].path]) conflict(path, 'simultaneous_renames');
    } else if (movedDrive && movedFtp.length === 0) {
      conflict(old.path, 'delete_vs_rename'); conflict(movedDrive.path, 'delete_vs_rename');
    } else if (!movedDrive && movedFtp.length === 1) {
      // A new Drive copy may already be mirrored after the old identity retired.
      // Accept only the exact common path and verified content, not a one-sided rename.
      const replacement = current.drive.get(key(movedFtp[0].path));
      if (replacement?.path === movedFtp[0].path && same(replacement, movedFtp[0])) continue;
      conflict(old.path, 'delete_vs_rename'); conflict(movedFtp[0].path, 'delete_vs_rename');
    } else if (movedDrive && movedFtp.length > 1) {
      for (const path of [old.path, movedDrive.path, ...movedFtp.map(file => file.path)]) conflict(path, 'rename_identity_ambiguous');
    }
  }

  // Stable Drive IDs identify Drive renames, including rename plus content edit.
  for (const old of state.files) {
    const normalized = key(old.path), d = current.drive.get(normalized), f = current.ftp.get(normalized);
    if (blockedPath(old.path) || d || !same(f, old)) continue;
    const moved = [...current.drive.values()].find(file => file.id === old.driveId && key(file.path) !== normalized);
    if (!moved || baseline.has(key(moved.path)) || blockedPath(moved.path)) continue;
    const destination = current.ftp.get(key(moved.path));
    if (destination && !same(destination, moved)) { conflict(old.path, 'rename_destination_conflict'); conflict(moved.path, 'rename_destination_conflict'); continue; }
    if (deferSource(moved)) { handled.add(normalized); handled.add(key(moved.path)); continue; }
    if (destination) group([remove(old, 'ftp', sourceIntent(moved, 'drive'))], 'rename');
    else if (same(moved, old)) group([{ type: 'move', side: 'ftp', from: old.path, path: moved.path, size: old.size, md5: old.md5, expected: expected(f), ...sourceIntent(moved, 'drive'), sourceAbsent: { side: 'drive', path: old.path, exact: true } }], 'rename');
    else group([copy(moved, 'drive'), remove(old, 'ftp', sourceIntent(moved, 'drive'))], 'rename', moved.size);
    handled.add(normalized); handled.add(key(moved.path));
  }

  // FTP has no stable file IDs: match only unique removed/added content identities.
  const missingFtp = state.files.filter(old => !handled.has(key(old.path)) && !current.ftp.has(key(old.path)) && same(current.drive.get(key(old.path)), old) && !blockedPath(old.path));
  const addedFtp = [...current.ftp.values()].filter(file => !baseline.has(key(file.path)) && !handled.has(key(file.path)) && !blockedPath(file.path));
  for (const old of missingFtp) {
    const oldMatches = missingFtp.filter(file => same(file, old)), newMatches = addedFtp.filter(file => same(file, old));
    if (oldMatches.length !== 1 || newMatches.length !== 1) continue;
    const moved = newMatches[0];
    const destination = current.drive.get(key(moved.path));
    if (destination && !same(destination, moved)) { conflict(old.path, 'rename_destination_conflict'); conflict(moved.path, 'rename_destination_conflict'); continue; }
    if (deferSource(moved)) { handled.add(key(old.path)); handled.add(key(moved.path)); continue; }
    if (destination) group([remove(old, 'drive', sourceIntent(moved, 'ftp'))], 'rename');
    else group([{ type: 'move', side: 'drive', from: old.path, path: moved.path, size: old.size, md5: old.md5, expected: expected(current.drive.get(key(old.path))), ...sourceIntent(moved, 'ftp'), sourceAbsent: { side: 'ftp', path: old.path, exact: true } }], 'rename');
    handled.add(key(old.path)); handled.add(key(moved.path));
  }

  for (const old of state.files) {
    const normalized = key(old.path);
    if (handled.has(normalized) || blockedPath(old.path)) continue;
    const d = current.drive.get(normalized), f = current.ftp.get(normalized);
    if (!d && !f || same(d, f)) continue;
    if (!d || !f) {
      const survivor = d || f, side = d ? 'drive' : 'ftp';
      if (same(survivor, old)) group([remove(old, side)], 'delete');
      else conflict(old.path, 'delete_vs_edit');
      continue;
    }
    const dChanged = !same(d, old), fChanged = !same(f, old);
    if (dChanged && fChanged) { conflict(old.path, 'simultaneous_edits'); continue; }
    const source = dChanged ? d : f, sourceSide = dChanged ? 'drive' : 'ftp', side = dChanged ? 'ftp' : 'drive';
    if (deferSource(source)) continue;
    group([remove(old, side, { ...sourceIntent(source, sourceSide), sourceAbsent: undefined }), copy(source, sourceSide)], 'replace', source.size);
  }
  for (const normalized of new Set([...current.drive.keys(), ...current.ftp.keys()])) {
    if (baseline.has(normalized) || handled.has(normalized)) continue;
    const d = current.drive.get(normalized), f = current.ftp.get(normalized), source = d || f;
    if (blockedPath(source.path)) continue;
    if (d && f) { if (!same(d, f)) conflict(source.path, 'simultaneous_additions'); continue; }
    if (!deferSource(source)) group([copy(source, d ? 'drive' : 'ftp')], 'add', source.size);
  }

  // Ambiguous same-content relocations retain data by copying before removing old paths.
  for (const side of ['drive', 'ftp']) {
    const additions = groups.filter(item => item.action === 'add' && item.operations[0]?.side === side);
    const deletions = groups.filter(item => item.action === 'delete' && item.operations[0]?.side === side);
    for (const addition of additions) {
      const target = addition.operations[0], deletion = deletions.find(item => item.operations.length && item.operations[0].md5 === target.md5 && item.operations[0].size === target.size);
      if (!deletion) continue;
      addition.action = 'rename'; addition.operations.push(...deletion.operations.map(operation => ({ ...operation, group: addition.id, action: 'rename', sourceSide: target.sourceSide, sourcePath: target.sourcePath, sourceExpected: target.sourceExpected })));
      addition.operations[0].action = 'rename'; deletion.operations = [];
    }
  }
  const priority = { add: 0, rename: 1, replace: 2, delete: 3 };
  groups.sort((a, b) => priority[a.action] - priority[b.action] || compare(a.operations[0] || { path: '' }, b.operations[0] || { path: '' }));
  const selected = [];
  let transferBytes = 0, recoveryBytes = 0, transferFiles = 0, affectedFiles = 0;
  for (const item of groups) {
    if (!item.operations.length || item.operations.some(operation => blockedPath(operation.path) || operation.from && blockedPath(operation.from))) continue;
    // Recovery writes consume the same allowance even when the active operation
    // only renames or removes a file. Compute this after relocation groups merge.
    const itemRecoveryBytes = item.operations.reduce((total, operation) => total + (['move', 'remove'].includes(operation.type) ? operation.size : 0), 0);
    if (affectedFiles + item.fileCount > config.maximumFilesPerRun || transferBytes + recoveryBytes + item.transferBytes + itemRecoveryBytes > config.maximumRunBytes) {
      deferred.push({ path: item.operations[0].path, reason: 'run_budget', action: item.action }); continue;
    }
    selected.push(...item.operations); affectedFiles += item.fileCount; transferBytes += item.transferBytes; recoveryBytes += itemRecoveryBytes;
    transferFiles += item.operations.filter(operation => operation.type === 'copy').length;
  }
  const directoryOps = [];
  const oldDirs = new Map(state.directories.map(directory => [key(directory.path), directory]));
  for (const normalized of new Set([...oldDirs.keys(), ...current.driveDirs.keys(), ...current.ftpDirs.keys()])) {
    const old = oldDirs.get(normalized), d = current.driveDirs.get(normalized), f = current.ftpDirs.get(normalized), path = d?.path || f?.path || old.path;
    if (blockedPath(path) || d && f) continue;
    const side = d ? 'ftp' : 'drive';
    if (!old) { if (d || f) directoryOps.push({ type: 'mkdir', side, path, sourceDirectory: { side: d ? 'drive' : 'ftp', path, ...((d || f).id ? { id: (d || f).id } : {}) }, group: `directory-${++sequence}`, action: 'directory' }); continue; }
    if (!d && !f) continue;
    const survivorSide = d ? 'drive' : 'ftp';
    const remaining = new Set([...current[survivorSide].values()].map(file => file.path));
    for (const operation of selected.filter(operation => operation.side === survivorSide)) {
      if (operation.type === 'remove') remaining.delete(operation.path);
      else if (operation.type === 'move') { remaining.delete(operation.from); remaining.add(operation.path); }
      else if (operation.type === 'copy') remaining.add(operation.path);
    }
    const unmanaged = current[survivorSide + 'Unmanaged'];
    if ([...remaining, ...unmanaged].some(file => under(file, path))) { skipped.push({ path, reason: 'directory_not_empty' }); continue; }
    directoryOps.push({ type: 'rmdir', side: survivorSide, path, sourceAbsent: { side: survivorSide === 'drive' ? 'ftp' : 'drive', path, exact: true, directory: true }, group: `directory-${++sequence}`, action: 'directory' });
  }
  const mkdir = directoryOps.filter(operation => operation.type === 'mkdir').sort((a, b) => a.path.split('/').length - b.path.split('/').length || compare(a, b));
  const rmdir = directoryOps.filter(operation => operation.type === 'rmdir').sort((a, b) => b.path.split('/').length - a.path.split('/').length || compare(a, b));
  return { operations: [...mkdir, ...selected, ...rmdir], conflicts, deferred, skipped, transferBytes, recoveryBytes, transferFiles, affectedFiles };
}

/** Approved is an intake feed: consuming a Drive file ID is permanent, including after retirement. */
export function planApprovedIngest(state, approvedItems, driveFiles, { now = Date.now(), config } = {}) {
  validateMirrorState(state, config);
  settings(config);
  const approved = normalizeFiles(approvedItems, { drive: true }).map, drive = normalizeFiles(driveFiles, { drive: true }).map;
  const consumedIds = new Set(state.approved.map(item => item.id)), operations = [], consumed = [], conflicts = [], deferred = [], skipped = [];
  let transferBytes = 0;
  for (const file of [...approved.values()].sort(compare)) {
    if (consumedIds.has(file.id)) { skipped.push({ path: file.path, reason: 'approved_already_consumed' }); continue; }
    if (!approvedPath(file.path, config)) { skipped.push({ path: file.path, reason: 'not_approved_category' }); continue; }
    const targetPath = approvedTargetPath(config, file.path), target = drive.get(key(targetPath));
    if (target) {
      if (target.path === targetPath && same(target, file)) consumed.push({ id: file.id, path: file.path, md5: file.md5 });
      else conflicts.push({ path: targetPath, reason: 'approved_destination_conflict' });
      continue;
    }
    const reason = ready(file, config, now);
    if (reason) { deferred.push({ path: file.path, reason }); continue; }
    if (operations.length >= config.maximumFilesPerRun || transferBytes + file.size > config.maximumRunBytes) { deferred.push({ path: file.path, reason: 'run_budget' }); continue; }
    operations.push({ type: 'copy', side: 'drive', path: targetPath, sourceSide: 'approved', sourcePath: file.path, size: file.size, md5: file.md5, sourceExpected: expected(file), group: `approved-${operations.length + 1}`, action: 'approved' });
    consumed.push({ id: file.id, path: file.path, md5: file.md5 }); transferBytes += file.size;
  }
  return { operations, consumed, conflicts, deferred, skipped, transferBytes, transferFiles: operations.length, affectedFiles: operations.length };
}
