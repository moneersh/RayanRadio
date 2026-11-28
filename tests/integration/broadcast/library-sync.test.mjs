import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, readFile, readdir, mkdir, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LIBRARY_FAILURE_PHASES, validateLibraryConfig, validateLibraryRemote, planLibraryTransfers, runLibrarySync } from '../../../scripts/broadcast/library-sync.mjs';

const now = Date.parse('2026-11-27T12:00:00Z');
const md5 = bytes => createHash('md5').update(bytes).digest('hex');
const config = overrides => ({
  version: 1, serviceId: 332, sourceRemote: 'approved', approvedFolderId: 'approved_folder_1234567890',
  destinationRemote: 'ftp', destinationHost: 'ftp.test.invalid', destinationPort: 2121, destinationProtocol: 'ftps',
  mediaRoot: '', destinationDirectory: 'RayanFM_Synced', inventoryRootVerified: true,
  quotaBytes: 10_000_000_000, reserveBytes: 1_000_000_000, minimumAgeSeconds: 300,
  maximumFileBytes: 500_000_000, maximumRunBytes: 1_000_000_000, maximumFilesPerRun: 20,
  rcloneConfig: '/private/rclone.conf', rcloneBinary: '/usr/bin/rclone', ffprobeBinary: '/usr/bin/ffprobe', stateDirectory: '/private/state',
  libraryRemote: 'library', libraryFolderId: 'library_folder_1234567890', ...overrides,
});
const item = (Path, Size = 100, overrides = {}) => ({ Path, Size, IsDir: false, ID: `drive-${Path}`, ModTime: new Date(now - 600_000).toISOString(), ...overrides });
const remoteConfig = value => `[approved]\ntype = drive\nscope = drive.readonly\nroot_folder_id = ${value.approvedFolderId}\n\n[ftp]\ntype = ftp\nhost = ${value.destinationHost}\nport = ${value.destinationPort}\nexplicit_tls = true\ntls = false\nno_check_certificate = false\npass = PRIVATE_FTP_TEST_VALUE\n\n[library]\ntype = drive\nscope = drive\nroot_folder_id = ${value.libraryFolderId}\nclient_id = 123456-test.apps.googleusercontent.com\nclient_secret = PRIVATE_CLIENT_TEST_VALUE\ntoken = {"refresh_token":"PRIVATE_REFRESH_TEST_VALUE"}\n`;

test('library configuration keeps the existing secure endpoint and an independently authorized user OAuth root', () => {
  const value = config();
  assert.equal(validateLibraryConfig(value), value);
  assert.deepEqual(validateLibraryRemote(remoteConfig(value), value), {});
  for (const override of [{ libraryRemote: 'approved' }, { libraryRemote: 'ftp' }, { libraryFolderId: value.approvedFolderId }, { libraryFolderId: 'REPLACE_LIBRARY_FOLDER' }, { libraryRemote: 'bad:remote' }, { destinationProtocol: 'ftp' }, { reserveBytes: 0 }, { extraFlags: '--delete-before' }]) assert.throws(() => validateLibraryConfig(config(override)));
  const text = remoteConfig(value);
  for (const bad of [text.replace('scope = drive\n', 'scope = drive.readonly\n'), text.replace(value.libraryFolderId, 'other_folder_1234567890'), text + 'service_account_file = /private/key.json\n', text + 'auth_url = https://attacker.invalid/\n', text.replace('123456-test.apps.googleusercontent.com', 'attacker.invalid'), text.replace('{"refresh_token":"PRIVATE_REFRESH_TEST_VALUE"}', '{}')]) assert.throws(() => validateLibraryRemote(bad, value));
});

test('plans both directions with full relative paths; existing paths are never overwritten or assumed equal by size', () => {
  const drive = [item('FromDrive.mp3'), item('Same.mp3'), item('Conflict.aac', 99)];
  const ftp = [item('Legacy/FromFTP.MP3'), item('same.MP3'), item('Conflict.aac', 100)];
  const plan = planLibraryTransfers(config(), drive, ftp, { free: 1_000_000 }, now);
  assert.deepEqual(plan.selected.map(file => [file.path, file.direction]), [['FromDrive.mp3', 'to-ftp'], ['Legacy/FromFTP.MP3', 'to-drive']]);
  assert.equal(plan.pendingToFtpBytes, 100);
  assert.equal(plan.pendingToDriveBytes, 100);
  assert.equal(plan.usedBytes, 300);
  assert.deepEqual(plan.skipped.map(file => file.reason), ['existing_path_unverified', 'existing_path_conflict']);
  assert.equal(plan.capacityBlocked, false);
});

test('only stable complete supported audio can travel in either direction, including FTP unknown timestamps', () => {
  const unsupported = ['.hidden.mp3', 'folder/.hidden/clip.mp3', 'clip.part.mp3', '~recording.mp3', 'clip.rayan-partial.mp3', 'clip.wav'].map(name => item(name));
  const plan = planLibraryTransfers(config(), [...unsupported, item('new.mp3', 100, { ModTime: new Date(now - 1000).toISOString() })], [item('epoch.mp3', 100, { ModTime: '1970-01-01T00:00:00Z' }), item('unknown.mp3', 100, { ModTime: '' }), item('empty.mp3', 0)], { free: 1000 }, now);
  assert.deepEqual(plan.selected, []);
  assert.equal(plan.skipped.filter(file => file.reason === 'not_eligible_audio').length, 7);
  assert.equal(plan.skipped.filter(file => file.reason === 'source_modification_time_unavailable').length, 2);
  assert.equal(plan.skipped.filter(file => file.reason === 'waiting_for_stable_source').length, 1);
});

test('whole-library FTP usage, pending uploads and Drive free space block both directions before copying', () => {
  const drive = [item('new.mp3', 100)], ftp = [item('.quota', 8_999_999_901)];
  const blocked = planLibraryTransfers(config(), drive, ftp, { free: 1000 }, now);
  assert.equal(blocked.ftpCapacityBlocked, true);
  assert.deepEqual(blocked.selected, []);
  const exact = planLibraryTransfers(config(), drive, [item('.quota', 8_999_999_900)], { free: 0 }, now);
  assert.equal(exact.capacityBlocked, false);
  assert.equal(exact.storageWarning, true);
  const fullDrive = planLibraryTransfers(config(), [], [item('incoming.mp3')], { free: 99 }, now);
  assert.equal(fullDrive.driveCapacityBlocked, true);
  assert.deepEqual(fullDrive.selected, []);
  for (const quota of [{}, { free: -1 }, { free: Infinity }]) assert.throws(() => planLibraryTransfers(config(), [], [], quota, now), /drive_free_space_unavailable/);
});

test('one file and byte budget is shared by both directions; ambiguous names and unsafe paths fail closed', () => {
  const plan = planLibraryTransfers(config({ maximumFileBytes: 150, maximumRunBytes: 200, maximumFilesPerRun: 2 }), [item('a.mp3'), item('oversized.mp3', 151)], [item('b.mp3'), item('c.mp3')], { free: 1000 }, now);
  assert.deepEqual(plan.selected.map(file => file.path), ['a.mp3', 'b.mp3']);
  assert.deepEqual(plan.deferred, [{ path: 'c.mp3', direction: 'to-drive' }]);
  assert.equal(plan.batchBytes, 200);
  assert.equal(plan.skipped[0].reason, 'file_exceeds_batch_budget');
  for (const files of [[item('a.mp3'), item('A.MP3')], [item('Café.mp3'), item('Cafe\u0301.mp3')], [item('../bad.mp3')], [item('bad\nname.mp3')]]) {
    assert.throws(() => planLibraryTransfers(config(), files, [], { free: 1000 }, now));
    assert.throws(() => planLibraryTransfers(config(), [], files, { free: 1000 }, now));
  }
});

async function harness(options = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'rayan-library-test-'));
  const value = config({ rcloneConfig: path.join(directory, 'rclone.conf'), stateDirectory: path.join(directory, 'state'), ...options.config });
  await writeFile(value.rcloneConfig, remoteConfig(value), { mode: 0o600 });
  const driveAudio = Buffer.from('Synthetic Drive recording used only with mocked transfer tools.');
  const ftpAudio = Buffer.from('Synthetic FTP recording used only with mocked transfer tools.');
  const drive = options.noDriveSource ? [] : [item('a-drive.mp3', driveAudio.length, { Hashes: { MD5: md5(driveAudio) } })];
  const ftp = options.noFtpSource ? [] : [item('legacy/b-ftp.mp3', ftpAudio.length, { ID: undefined })];
  const payloads = new Map([['library:a-drive.mp3', driveAudio], ['ftp:legacy/b-ftp.mp3', ftpAudio]]);
  const calls = [];
  let aboutCalls = 0, ftpLists = 0, driveLists = 0, writes = 0;
  const run = async (binary, args) => {
    calls.push({ binary, args });
    if (args[0] === 'version') return 'rclone v1.73.1\nos/version: test';
    if (args[0] === 'about') { aboutCalls++; return JSON.stringify({ free: options.driveQuotaChanged && aboutCalls > 1 ? 0 : 10_000_000 }); }
    if (args[0] === 'backend') return JSON.stringify({ Features: { PartialUploads: options.partialUploads !== false } });
    if (binary.endsWith('ffprobe')) return JSON.stringify({ format: { format_name: options.badAudio ? 'mov,mp4' : 'mp3', duration: '60' }, streams: [{ codec_type: 'audio', codec_name: 'mp3' }] });
    if (args[0] === 'lsjson' && args[1] === 'library:') {
      driveLists++;
      const extra = options.driveTargetRace && driveLists > 1 ? [item('legacy/b-ftp.mp3', ftpAudio.length)] : [];
      return JSON.stringify([...drive, ...extra]);
    }
    if (args[0] === 'lsjson' && args[1] === 'ftp:') {
      ftpLists++;
      const extra = options.ftpQuotaChanged && ftpLists > 1 ? [item('legacy/quota.bin', 9_000_000_000)] : options.ftpTargetRace && ftpLists > 1 ? [item('a-drive.mp3', driveAudio.length)] : [];
      return JSON.stringify([...ftp, ...extra]);
    }
    if (args[0] === 'lsjson' && args.includes('--stat')) {
      const isDrive = args[1].startsWith('library:');
      const file = (isDrive ? drive : ftp).find(entry => entry.Path === args[1].slice(args[1].indexOf(':') + 1));
      return JSON.stringify({ ...file, ...(options.sourceChanged === (isDrive ? 'drive' : 'ftp') ? { ModTime: new Date(now).toISOString() } : {}) });
    }
    if (args[0] === 'copyto' && (args[1].startsWith('library:') || args[1].startsWith('ftp:'))) {
      if (options.downloadFails) throw Object.assign(new Error('rclone_command_failed'), { failureClass: options.failureClass, stderr: 'PRIVATE_FTP_TEST_VALUE filename.mp3' });
      const payload = payloads.get(args[1]);
      // Rclone's accounting can include a completed first read plus a retried read,
      // although the final local recording still contains exactly one file.
      if (options.retryAccounting) {
        const allowance = Number.parseInt(args[args.indexOf('--max-transfer') + 1], 10);
        if (allowance < payload.length * 2) throw Object.assign(new Error('rclone_command_failed'), { failureClass: 'transfer_limit' });
      }
      const corrupted = options.corruptStage && args[1] === 'library:a-drive.mp3' || options.corruptReadback && args[1] === 'ftp:a-drive.mp3';
      await writeFile(args[2], corrupted ? Buffer.from('corrupt') : payload);
      return '';
    }
    if (args[0] === 'copyto' && (args[2].startsWith('library:') || args[2].startsWith('ftp:'))) {
      writes++;
      if (options.writeFails) throw new Error('Provider PRIVATE_REFRESH_TEST_VALUE failure');
      const payload = await readFile(args[1]);
      payloads.set(args[2], payload);
      const isDrive = args[2].startsWith('library:'), relative = args[2].slice(args[2].indexOf(':') + 1);
      (isDrive ? drive : ftp).push(item(relative, payload.length, { ...(isDrive ? { Hashes: { MD5: options.badDriveHash ? '0'.repeat(32) : md5(payload) } } : { ID: undefined }) }));
      return '';
    }
    throw new Error('Unexpected mocked library command');
  };
  return { directory, value, calls, run, writes: () => writes, drive, ftp, close: () => rm(directory, { recursive: true, force: true }) };
}

test('dry run reads both inventories and Drive space without downloading, probing or uploading media', async () => {
  const context = await harness();
  try {
    const result = await runLibrarySync(context.value, { run: context.run, now: () => now });
    assert.equal(result.status, 'dry-run-complete');
    assert.equal(result.plan.selected.length, 2);
    assert.equal(context.calls.some(call => call.args[0] === 'copyto' || call.binary.endsWith('ffprobe')), false);
    assert.deepEqual((await readdir(context.value.stateDirectory)).sort(), ['library-last-run.json']);
  } finally { await context.close(); }
});

test('apply copies and hash-verifies both directions; subsequent runs cannot echo files or issue destructive commands', async () => {
  const context = await harness();
  try {
    const result = await runLibrarySync(context.value, { apply: true, run: context.run, now: () => now });
    assert.equal(result.status, 'complete');
    assert.deepEqual(result.copied.map(file => [file.direction, file.verified]), [['to-ftp', 'md5'], ['to-drive', 'md5']]);
    assert.equal(context.writes(), 2);
    assert.equal(context.drive.length, 2);
    assert.equal(context.ftp.length, 2);
    const again = await runLibrarySync(context.value, { apply: true, run: context.run, now: () => now });
    assert.deepEqual(again.copied, []);
    assert.equal(context.writes(), 2);
    assert.ok(context.calls.every(call => !['sync', 'bisync', 'delete', 'deletefile', 'purge', 'move', 'moveto', 'rmdir'].includes(call.args[0])));
    assert.ok(context.calls.filter(call => call.args[0] === 'copyto').every(call => call.args.includes('--ignore-existing') && call.args.includes('--immutable') && call.args.includes('--inplace=false')));
    assert.ok(context.calls.some(call => call.args[0] === 'copyto' && call.args[1] === 'ftp:a-drive.mp3'), 'New FTP uploads require a downloaded hash check');
    assert.deepEqual((await readdir(context.value.stateDirectory)).sort(), ['library-audit.ndjson', 'library-last-run.json']);
  } finally { await context.close(); }
});

test('source downloads and FTP readback permit bounded retry accounting while keeping exact file and hash checks', async () => {
  const context = await harness({ retryAccounting: true });
  try {
    const result = await runLibrarySync(context.value, { apply: true, run: context.run, now: () => now });
    assert.equal(result.status, 'complete');
    const downloads = context.calls.filter(call => call.args[0] === 'copyto' && (call.args[1].startsWith('library:') || call.args[1].startsWith('ftp:')));
    assert.equal(downloads.length, 3, 'Drive source, FTP source and new FTP upload readback all need a bounded allowance');
    for (const { args } of downloads) {
      const relative = args[1].slice(args[1].indexOf(':') + 1);
      const file = [...context.drive, ...context.ftp].find(entry => entry.Path === relative);
      assert.equal(args[args.indexOf('--max-transfer') + 1], `${file.Size * 4 + 16 * 1024 * 1024}B`);
      assert.equal(args[args.indexOf('--cutoff-mode') + 1], 'HARD');
      assert.equal(args[args.indexOf('--multi-thread-streams') + 1], '0');
    }
    assert.ok(result.copied.every(file => file.verified === 'md5'));
  } finally { await context.close(); }
  const corrupt = await harness({ corruptStage: true, noFtpSource: true });
  try {
    await assert.rejects(() => runLibrarySync(corrupt.value, { apply: true, run: corrupt.run, now: () => now }), /staged_library_source_changed/);
    assert.equal(corrupt.writes(), 0, 'The larger accounting allowance must not permit a wrong-sized staged recording');
  } finally { await corrupt.close(); }
});

test('changed source, staging corruption, quota changes and destination races stop before any upload', async () => {
  const cases = [
    [{ sourceChanged: 'drive', noFtpSource: true }, 'library_source_changed_during_run'],
    [{ sourceChanged: 'ftp', noDriveSource: true }, 'library_source_changed_during_run'],
    [{ corruptStage: true, noFtpSource: true }, 'staged_library_source_changed'],
    [{ ftpQuotaChanged: true }, 'storage_changed_during_run'],
    [{ driveQuotaChanged: true }, 'drive_storage_changed_during_run'],
    [{ ftpTargetRace: true, noFtpSource: true }, 'library_destination_changed_during_run'],
    [{ driveTargetRace: true, noDriveSource: true }, 'library_destination_changed_during_run'],
    [{ partialUploads: false }, 'temporary_remote_uploads_not_supported'],
    [{ badAudio: true }, 'invalid_audio_recording'],
  ];
  for (const [options, message] of cases) {
    const context = await harness(options);
    try {
      await assert.rejects(() => runLibrarySync(context.value, { apply: true, run: context.run, now: () => now }), { message });
      assert.equal(context.writes(), 0, message);
      assert.deepEqual((await readdir(context.value.stateDirectory)).sort(), ['library-last-run.json']);
    } finally { await context.close(); }
  }
});

test('wrong uploaded content is a failed run; reports sanitize provider failures and private staging is removed', async () => {
  for (const [options, message] of [[{ corruptReadback: true, noFtpSource: true }, 'library_upload_hash_verification_failed'], [{ badDriveHash: true, noDriveSource: true }, 'library_import_hash_verification_failed'], [{ writeFails: true }, 'library_sync_failed']]) {
    const context = await harness(options);
    try {
      await assert.rejects(() => runLibrarySync(context.value, { apply: true, run: context.run, now: () => now }), { message });
      const contents = await readFile(path.join(context.value.stateDirectory, 'library-last-run.json'), 'utf8');
      assert.equal(contents.includes('PRIVATE_'), false);
      assert.equal(JSON.parse(contents).status, 'failed');
      assert.deepEqual((await readdir(context.value.stateDirectory)).sort(), ['library-last-run.json']);
    } finally { await context.close(); }
  }
});

test('failure diagnostics retain only allowlisted operation phases and bounded tool classes without remote details', async () => {
  assert.ok(Object.isFrozen(LIBRARY_FAILURE_PHASES));
  for (const [failureClass, expected] of [['not_found', 'not_found'], ['authorization', 'authorization'], ['PRIVATE_FTP_TEST_VALUE filename.mp3', 'unknown'], [undefined, 'unknown']]) {
    const context = await harness({ downloadFails: true, failureClass, noDriveSource: true });
    try {
      const error = await runLibrarySync(context.value, { apply: true, run: context.run, now: () => now }).then(() => null, value => value);
      assert.equal(error.message, 'rclone_command_failed');
      assert.equal(error.report.failedPhase, 'download_from_ftp');
      assert.equal(error.report.failureClass, expected);
      const contents = await readFile(path.join(context.value.stateDirectory, 'library-last-run.json'), 'utf8');
      assert.equal(contents.includes('PRIVATE_'), false);
      assert.equal(contents.includes('filename.mp3'), false);
      assert.equal(contents.includes('stderr'), false);
      assert.deepEqual((await readdir(context.value.stateDirectory)).sort(), ['library-last-run.json']);
    } finally { await context.close(); }
  }
});

test('private credentials, the shared transfer lock and root verification are enforced before remote commands', async () => {
  const context = await harness();
  try {
    await chmod(context.value.rcloneConfig, 0o644);
    await assert.rejects(() => runLibrarySync(context.value, { run: context.run }), /private_owned_file_required/);
    await chmod(context.value.rcloneConfig, 0o600);
    await assert.rejects(() => runLibrarySync({ ...context.value, inventoryRootVerified: false }, { apply: true, run: context.run }), /whole_library_inventory_not_verified/);
    await mkdir(context.value.stateDirectory, { mode: 0o700 });
    await mkdir(path.join(context.value.stateDirectory, 'run.lock'));
    await assert.rejects(() => runLibrarySync(context.value, { run: context.run }), /another_run_or_stale_lock/);
    assert.equal(context.calls.length, 0);
  } finally { await context.close(); }
});

test('supplemental CA verification applies to every FTP process and never to Google or audio probing', async () => {
  const context = await harness();
  try {
    const caFile = path.join(context.directory, 'shoutstream-ca.pem');
    await writeFile(caFile, await readFile(new URL('../../../deployment/broadcast/public-ca/letsencrypt-yr2-chain.pem', import.meta.url)), { mode: 0o600 });
    const result = await runLibrarySync({ ...context.value, destinationCaFile: caFile }, { apply: true, run: context.run, now: () => now });
    assert.equal(result.status, 'complete');
    const ftp = context.calls.filter(call => call.args.some(arg => arg.startsWith('ftp:')));
    const drive = context.calls.filter(call => call.args.some(arg => arg.startsWith('library:')));
    assert.ok(ftp.length > 5);
    assert.ok(ftp.every(call => call.args[call.args.indexOf('--ca-cert') + 1] === caFile));
    assert.ok(drive.every(call => !call.args.includes('--ca-cert')));
    assert.ok(context.calls.filter(call => call.binary.endsWith('ffprobe')).every(call => !call.args.includes('--ca-cert')));
  } finally { await context.close(); }
});
