import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { mkdtemp, writeFile, readFile, rm, mkdir, chmod, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validateConfig, validateRemoteConfig, planTransfers, storageUsage, libraryInventoryEvidence, validateAudioProbe, downloadTransferAllowance, runSync, executeTool, toolFailureClass, toolFailureHints } from '../../../scripts/broadcast/sync.mjs';

const now = Date.parse('2026-11-27T12:00:00Z');
const config = overrides => ({
  version: 1, serviceId: 332, sourceRemote: 'rayan-drive', approvedFolderId: 'approved_folder_1234567890',
  destinationRemote: 'shoutstream', destinationHost: 'ftp.test.invalid', destinationPort: 21, destinationProtocol: 'ftps',
  mediaRoot: '', destinationDirectory: 'RayanFM_Synced', inventoryRootVerified: true,
  quotaBytes: 10_000_000_000, reserveBytes: 1_000_000_000, minimumAgeSeconds: 300,
  maximumFileBytes: 500_000_000, maximumRunBytes: 1_000_000_000, maximumFilesPerRun: 20,
  rcloneConfig: '/etc/rayan-broadcast/rclone.conf', rcloneBinary: '/usr/bin/rclone', ffprobeBinary: '/usr/bin/ffprobe', stateDirectory: '/var/lib/rayan-broadcast', ...overrides,
});
const item = (relative = 'Music/Morning/track.MP3', size = 100, overrides = {}) => ({ Path: relative, Size: size, IsDir: false, ID: `drive-${relative}`, ModTime: new Date(now - 600_000).toISOString(), ...overrides });
const remoteConfig = value => `[rayan-drive]\ntype = drive\nscope = drive.readonly\nroot_folder_id = ${value.approvedFolderId}\ntoken = PRIVATE_OAUTH_TEST_VALUE\n[shoutstream]\ntype = ftp\nhost = ${value.destinationHost}\nport = 21\nexplicit_tls = true\ntls = false\nno_check_certificate = false\npass = PRIVATE_FTP_TEST_VALUE\n`;

test('10GB hard ceiling, 1GB reserve, approved folder and secure endpoint cannot be bypassed', () => {
  assert.equal(validateConfig(config()).quotaBytes, 10_000_000_000);
  for (const change of [{ quotaBytes: 10_000_000_001 }, { reserveBytes: 999_999_999 }, { approvedFolderId: 'REPLACE_WITH_APPROVED_FOLDER_ID' }, { destinationPort: 8078 }, { destinationPort: 2020 }, { destinationProtocol: 'ftp' }, { destinationDirectory: 'intro' }, { mediaRoot: '../intro' }, { minimumAgeSeconds: 0 }, { extraFlags: '--delete-before' }]) {
    assert.throws(() => validateConfig(config(change)));
  }
});

test('transport validation requires read-only Drive, explicit FTPS TLS verification or verified SFTP host keys', () => {
  const value = config(), text = remoteConfig(value);
  assert.deepEqual(validateRemoteConfig(text, value), {});
  for (const invalid of [text.replace('explicit_tls = true', 'explicit_tls = false'), text.replace('tls = false', 'tls = true'), text.replace('no_check_certificate = false', 'no_check_certificate = true'), text.replace('scope = drive.readonly', 'scope = drive'), text.replace('host = ftp.test.invalid', 'host = other.test.invalid')]) assert.throws(() => validateRemoteConfig(invalid, value));
  const sftp = text.slice(0, text.indexOf('[shoutstream]')) + '[shoutstream]\ntype = sftp\nhost = ftp.test.invalid\nport = 22\nshell_type = none\nknown_hosts_file = /etc/rayan-broadcast/known_hosts\n';
  assert.deepEqual(validateRemoteConfig(sftp, config({ destinationProtocol: 'sftp', destinationPort: 22 })), { knownHostsFile: '/etc/rayan-broadcast/known_hosts' });
  assert.throws(() => validateRemoteConfig(sftp.replace('/etc/rayan-broadcast/known_hosts', 'none'), config({ destinationProtocol: 'sftp', destinationPort: 22 })));
  assert.throws(() => validateRemoteConfig(sftp.replace('shell_type = none', 'shell_type = unix'), config({ destinationProtocol: 'sftp', destinationPort: 22 })));
});

test('plans only stable approved MP3/AAC with case-insensitive extensions, never submissions or partial files', () => {
  const source = [item(), item('Recorded_Programs/News/news.AAC'), item('Jingles/new.mp3', 100, { ModTime: new Date(now - 60_000).toISOString() }), item('01_Submissions/unapproved.mp3'), item('Music/Morning/clip.WAV'), item('Jingles/track.part.mp3'), item('Music/song.mp3'), item('Music/Morning/zero.mp3', 0), item('Jingles/.hidden.mp3')];
  const plan = planTransfers(config(), source, [], now);
  assert.deepEqual(plan.selected.map(file => file.path), ['Music/Morning/track.MP3', 'Recorded_Programs/News/news.AAC']);
  assert.equal(plan.skipped.filter(file => file.reason === 'waiting_for_stable_source').length, 1);
  assert.equal(plan.skipped.filter(file => file.reason === 'not_eligible_audio').length, 6);
});

test('root intake maps reviewed schedule categories without a wrapper or changing the media account scope', () => {
  const paths = [
    ...['General', 'Fairuz', 'Lebanese_Variety', 'Mountain_Heritage', 'Modern_Tarab', 'Gulf', 'Classic_Tarab'].map(name => `Music/${name}/track.mp3`),
    ...['Morning_Show', 'Legal_Current', 'Sawt_Al_Suwayda', 'Rababah_Abu_Talal', 'Anqeed_Nabati_UNCONFIRMED'].map(name => `Recorded_Programs/${name}/episode.aac`),
    'Jingles/Station_IDs/station.mp3', 'Advertisements/spot.mp3',
  ];
  const root = config({ destinationDirectory: '' });
  assert.equal(validateConfig(root).mediaRoot, '');
  const plan = planTransfers(root, paths.map(relative => item(relative)), [], now);
  assert.equal(plan.selected.length, paths.length);
  assert.deepEqual(plan.selected.map(file => file.target).sort(), [...paths].sort());
  assert.ok(plan.selected.every(file => file.target === file.path));
  assert.equal(planTransfers(config(), [item(paths[0])], [], now).selected[0].target, `RayanFM_Synced/${paths[0]}`, 'Existing wrapper configuration remains compatible');
  const occupied = planTransfers(root, [item(paths[0])], [item(paths[0])], now);
  assert.equal(occupied.selected.length, 0);
  assert.equal(occupied.skipped[0].reason, 'existing_path_unverified');
});

test('root intake retains the category and path restrictions', () => {
  const rejected = ['Music/Unreviewed/track.mp3', 'Recorded_Programs/Other/episode.mp3', 'root.mp3', 'Jingles/Station_IDs/.private.mp3', 'Jingles/Station_IDs/station.rayan-partial.mp3', 'Music/Fairuz/clip.wav', 'Music/Morning/old-layout.mp3', 'Recorded_Programs/Interviews/old-layout.mp3', 'Jingles/full-song.mp3'];
  const plan = planTransfers(config({ destinationDirectory: '' }), rejected.map(relative => item(relative)), [], now);
  assert.deepEqual(plan.selected, []);
  assert.equal(plan.skipped.length, rejected.length);
  assert.equal(planTransfers(config(), rejected.slice(-3).map(relative => item(relative)), [], now).selected.length, 3, 'Legacy folders remain valid only for wrapper intake');
  for (const destinationDirectory of [undefined, null, '.', '/', '../', 'Music', 'another-wrapper', 'RayanFM_Synced/child']) {
    assert.throws(() => validateConfig(config({ destinationDirectory })), /invalid_destination_scope/);
  }
});

test('capacity includes legacy and non-audio files outside the synchronized folder and preserves the reserve', () => {
  const legacy = [item('Ziad RAHBANI/music.mp3', 8_800_000_000), item('intro/open.mp3', 100_000_000), item('ondemand/notes.bin', 50_000_000)];
  const exact = planTransfers(config(), [item('Jingles/new.mp3', 50_000_000)], legacy, now);
  assert.equal(exact.capacityBlocked, false);
  assert.equal(exact.usedBytes + exact.pendingBytes, 9_000_000_000);
  const blocked = planTransfers(config(), [item('Jingles/new.mp3', 50_000_001)], legacy, now);
  assert.equal(blocked.capacityBlocked, true);
  assert.deepEqual(blocked.selected, []);
  assert.throws(() => storageUsage([item('unknown.mp3', -1)]), /unknown_remote_file_size/);
  assert.equal(storageUsage([item('.ftpquota', 13)]).used, 13, 'Hidden non-media files still count toward storage');
});

test('root comparison includes empty legacy folders while reporting no arbitrary directory or file names', () => {
  const roots = ['RayanFM_Synced', 'Ziad RAHBANI', 'intro', 'ondemand', 'PRIVATE_FOLDER'];
  const evidence = libraryInventoryEvidence(roots.map(Path => ({ Path, IsDir: true, Size: -1 })), [item('Ziad RAHBANI/PRIVATE_RECORDING.mp3'), item('.ftpquota', 13)]);
  assert.deepEqual(evidence, { fileCount: 2, rootDirectoryCount: 5, expectedRootsPresent: { RayanFM_Synced: true, 'Ziad RAHBANI': true, intro: true, ondemand: true } });
  assert.equal(JSON.stringify(evidence).includes('PRIVATE_'), false);
  assert.deepEqual(libraryInventoryEvidence([{ Path: 'INTRO', IsDir: true }], []).expectedRootsPresent, { RayanFM_Synced: false, 'Ziad RAHBANI': false, intro: true, ondemand: false });
  for (const invalid of [null, [{ Path: 'intro', IsDir: false }], [{ Path: 'intro/child', IsDir: true }], [{ Path: '../intro', IsDir: true }], [{ Path: 'intro', IsDir: true }, { Path: 'INTRO', IsDir: true }]]) assert.throws(() => libraryInventoryEvidence(invalid, []));
});

test('storage warning begins at 8 GB of current plus pending storage before the 9 GB transfer ceiling', () => {
  const below = planTransfers(config(), [item('Jingles/new.mp3', 100)], [item('intro/current.mp3', 7_999_999_899)], now);
  assert.equal(below.storageWarning, false);
  const warning = planTransfers(config(), [item('Jingles/new.mp3', 100)], [item('intro/current.mp3', 7_999_999_900)], now);
  assert.equal(warning.storageWarning, true);
  assert.equal(warning.storageWarningThresholdBytes, 8_000_000_000);
  assert.equal(warning.capacityBlocked, false);
});

test('existing paths are never replaced and mismatched sizes are reported as conflicts', () => {
  const source = [item('Jingles/old.mp3'), item('Jingles/changed.mp3'), item('Jingles/new.mp3')];
  const destination = [item('RayanFM_Synced/Jingles/OLD.mp3'), item('RayanFM_Synced/Jingles/changed.mp3', 99)];
  const plan = planTransfers(config(), source, destination, now);
  assert.deepEqual(plan.selected.map(file => file.path), ['Jingles/new.mp3']);
  assert.deepEqual(plan.skipped.map(file => file.reason), ['existing_path_unverified', 'existing_path_conflict']);
});

test('duplicate Drive names, Unicode/case collisions, traversal and ambiguous destination files fail closed', () => {
  for (const input of [[item(), item()], [item('Jingles/Café.mp3'), item('Jingles/Cafe\u0301.mp3')], [item('Jingles/A.mp3'), item('Jingles/a.mp3')], [item('../intro/file.mp3')], [item('Jingles/unsafe\nname.mp3')]]) assert.throws(() => planTransfers(config(), input, [], now));
  assert.throws(() => planTransfers(config(), [], [item('intro/A.mp3'), item('intro/a.mp3')], now), /ambiguous_destination_paths/);
});

test('batch limits defer new recordings and never schedule an oversized recording', () => {
  const plan = planTransfers(config({ maximumFileBytes: 150, maximumRunBytes: 200, maximumFilesPerRun: 2 }), [item('Jingles/a.mp3', 100), item('Jingles/b.mp3', 100), item('Jingles/c.mp3', 100), item('Jingles/oversized.mp3', 151)], [], now);
  assert.equal(plan.selected.length, 2);
  assert.deepEqual(plan.deferred, ['Jingles/c.mp3']);
  assert.equal(plan.skipped[0].reason, 'file_exceeds_batch_budget');
});

test('ffprobe validation rejects non-audio, empty, excessive-duration and disguised unsupported containers', () => {
  const valid = { format: { format_name: 'mp3', duration: '60.25' }, streams: [{ codec_type: 'audio', codec_name: 'mp3' }] };
  assert.equal(validateAudioProbe(valid), 60.25);
  for (const bad of [{}, { ...valid, format: { format_name: 'mov,mp4', duration: '60' } }, { ...valid, format: { format_name: 'mp3', duration: '0' } }, { ...valid, format: { format_name: 'mp3', duration: '86401' } }, { ...valid, streams: [{ codec_type: 'video', codec_name: 'h264' }] }, { ...valid, streams: [{ codec_type: 'audio', codec_name: 'flac' }] }]) assert.throws(() => validateAudioProbe(bad));
  assert.equal(validateAudioProbe({ ...valid, streams: [...valid.streams, { codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } }] }), 60.25);
});

test('download retry allowance is finite and distinct from the unchanged recording and storage budgets', () => {
  assert.equal(downloadTransferAllowance(1), 16_777_220);
  assert.equal(downloadTransferAllowance(500_000_000), 2_016_777_216);
  const largest = Math.floor((Number.MAX_SAFE_INTEGER - 16_777_216) / 4);
  assert.equal(Number.isSafeInteger(downloadTransferAllowance(largest)), true);
  for (const invalid of [0, -1, 1.5, NaN, Infinity, '100', Number.MAX_SAFE_INTEGER, largest + 1]) assert.throws(() => downloadTransferAllowance(invalid), /invalid_download_/);
  assert.equal(config().maximumFileBytes, 500_000_000);
  assert.equal(config().maximumRunBytes, 1_000_000_000);
  assert.equal(config().quotaBytes - config().reserveBytes, 9_000_000_000);
});

async function harness(options = {}) {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-broadcast-test-'));
  const value = config({ stateDirectory: path.join(folder, 'state'), rcloneConfig: path.join(folder, 'rclone.conf'), ...options.config });
  await writeFile(value.rcloneConfig, remoteConfig(value), { mode: 0o600 });
  const audio = Buffer.from('Synthetic mocked MP3 bytes, never uploaded to a real provider.');
  const file = item('Jingles/approved.MP3', audio.length, { Hashes: { MD5: createHash('md5').update(audio).digest('hex') } });
  const calls = [], destination = [];
  let uploaded = false;
  const run = async (binary, args) => {
    calls.push({ binary, args });
    if (args[0] === 'version') return 'rclone v1.73.1\nos/version: test';
    if (args[0] === 'backend') return JSON.stringify({ Features: { PartialUploads: options.partialUploads !== false } });
    if (binary.endsWith('ffprobe')) return JSON.stringify({ format: { format_name: 'mp3', duration: '60' }, streams: [{ codec_type: 'audio', codec_name: 'mp3' }] });
    if (args[0] === 'lsjson' && args[1] === 'rayan-drive:') return JSON.stringify([file]);
    if (args[0] === 'lsjson' && args[1].startsWith('rayan-drive:')) return JSON.stringify({ ...file, ...(options.sourceChanged ? { ModTime: new Date(now - 1000).toISOString() } : {}) });
    if (args[0] === 'lsjson' && args[1] === 'shoutstream:') {
      if (args.includes('--dirs-only')) return JSON.stringify(['RayanFM_Synced', 'Ziad RAHBANI', 'intro', 'ondemand'].map(Path => ({ Path, IsDir: true, Size: -1 })));
      const extra = options.storageChanged && calls.filter(call => call.args[0] === 'lsjson' && call.args[1] === 'shoutstream:' && call.args.includes('--recursive')).length > 1 ? [item('intro/other.mp3', 9_000_000_000)] : [];
      return JSON.stringify([...destination, ...extra]);
    }
    if (args[0] === 'copyto' && args[1].startsWith('rayan-drive:')) { await writeFile(args[2], options.corruptStage ? 'bad' : audio); return ''; }
    if (args[0] === 'copyto' && args[2].startsWith('shoutstream:')) {
      uploaded = true;
      if (options.uploadFails) throw new Error('Provider error PRIVATE_FTP_TEST_VALUE');
      destination.push(item('RayanFM_Synced/Jingles/approved.MP3', audio.length)); return '';
    }
    throw new Error('Unexpected fake command');
  };
  return { folder, value, file, calls, run, uploaded: () => uploaded, close: () => rm(folder, { recursive: true, force: true }) };
}

test('default dry run performs inventories only; apply stages, probes and verifies one new copy without delete commands', async () => {
  const context = await harness();
  try {
    const dry = await runSync(context.value, { run: context.run, now: () => now });
    assert.equal(dry.status, 'dry-run-complete');
    assert.deepEqual(dry.libraryInventory, { fileCount: 0, rootDirectoryCount: 4, expectedRootsPresent: { RayanFM_Synced: true, 'Ziad RAHBANI': true, intro: true, ondemand: true } });
    const rootListing = context.calls.find(call => call.args.includes('--dirs-only'));
    assert.equal(rootListing.args[1], 'shoutstream:');
    assert.equal(rootListing.args.includes('--recursive'), false, 'Empty top-level folders must be inventoried separately');
    assert.equal(context.calls.some(call => call.args[0] === 'copyto'), false);
    const result = await runSync(context.value, { apply: true, run: context.run, now: () => now });
    assert.equal(result.status, 'complete'); assert.equal(result.uploaded.length, 1);
    assert.equal(context.uploaded(), true);
    const probe = context.calls.find(call => call.binary.endsWith('ffprobe'));
    assert.ok(probe);
    assert.equal(probe.args[probe.args.indexOf('-protocol_whitelist') + 1], 'file');
    assert.equal(probe.args[probe.args.indexOf('-format_whitelist') + 1], 'mp3,aac');
    assert.ok(probe.args.indexOf('-protocol_whitelist') < probe.args.length - 1);
    assert.ok(probe.args.indexOf('-format_whitelist') < probe.args.length - 1);
    assert.ok(context.calls.filter(call => call.args[0] === 'copyto').every(call => call.args.includes('--ignore-existing') && call.args.includes('--immutable') && call.args.includes('--inplace=false')));
    const download = context.calls.find(call => call.args[0] === 'copyto' && call.args[1].startsWith('rayan-drive:'));
    assert.equal(download.args[download.args.indexOf('--max-transfer') + 1], `${downloadTransferAllowance(context.file.Size)}B`);
    assert.equal(download.args[download.args.indexOf('--cutoff-mode') + 1], 'HARD');
    assert.equal(download.args[download.args.indexOf('--multi-thread-streams') + 1], '0');
    assert.ok(context.calls.every(call => !['sync', 'delete', 'deletefile', 'purge', 'move', 'moveto'].includes(call.args[0])));
    const report = JSON.parse(await readFile(path.join(context.value.stateDirectory, 'last-run.json'), 'utf8'));
    assert.equal(report.status, 'complete');
    assert.equal(JSON.stringify(report).includes('PRIVATE_'), false);
    assert.deepEqual((await readdir(context.value.stateDirectory)).sort(), ['audit.ndjson', 'last-run.json']);
  } finally { await context.close(); }
});

test('live apply stops on stale source, corrupt staging, new storage use or unsupported partial uploads', async () => {
  for (const [options, error] of [[{ sourceChanged: true }, 'source_changed_during_run'], [{ corruptStage: true }, 'staged_source_changed'], [{ storageChanged: true }, 'storage_changed_during_run'], [{ partialUploads: false }, 'temporary_remote_uploads_not_supported']]) {
    const context = await harness(options);
    try {
      await assert.rejects(() => runSync(context.value, { apply: true, run: context.run, now: () => now }), { message: error });
      assert.equal(context.uploaded(), false);
      assert.deepEqual((await readdir(context.value.stateDirectory)).sort(), ['last-run.json']);
    } finally { await context.close(); }
  }
});

test('another run, permissive credential permissions and unverified quota root cannot start transfers', async () => {
  const context = await harness();
  try {
    await mkdir(context.value.stateDirectory, { mode: 0o700 }); await mkdir(path.join(context.value.stateDirectory, 'run.lock'));
    await assert.rejects(() => runSync(context.value, { run: context.run }), { message: 'another_run_or_stale_lock' });
    assert.equal(context.calls.length, 0);
    await rm(path.join(context.value.stateDirectory, 'run.lock'), { recursive: true });
    await chmod(context.value.rcloneConfig, 0o644);
    await assert.rejects(() => runSync(context.value, { run: context.run }), { message: 'private_owned_file_required' });
    await chmod(context.value.rcloneConfig, 0o600);
    await assert.rejects(() => runSync({ ...context.value, inventoryRootVerified: false }, { apply: true, run: context.run }), { message: 'whole_library_inventory_not_verified' });
    assert.equal(context.uploaded(), false);
  } finally { await context.close(); }
});

test('provider failures leave a sanitized failure report and release the lock and local staging', async () => {
  const context = await harness({ uploadFails: true });
  try {
    await assert.rejects(() => runSync(context.value, { apply: true, run: context.run, now: () => now }), { message: 'sync_failed' });
    const output = await readFile(path.join(context.value.stateDirectory, 'last-run.json'), 'utf8');
    assert.equal(output.includes('PRIVATE_'), false);
    assert.deepEqual((await readdir(context.value.stateDirectory)).sort(), ['last-run.json']);
  } finally { await context.close(); }
});

test('verified official CA bundle is supplied only to destination commands, never Drive processes', async () => {
  const context = await harness();
  try {
    const pem = await readFile(new URL('../../../deployment/broadcast/public-ca/letsencrypt-yr2-chain.pem', import.meta.url), 'utf8');
    const caFile = path.join(context.folder, 'shoutstream-ca.pem');
    await writeFile(caFile, pem, { mode: 0o600 });
    const result = await runSync({ ...context.value, destinationCaFile: caFile }, { apply: true, run: context.run, now: () => now });
    assert.equal(result.status, 'complete');
    const destination = context.calls.filter(call => call.args[0] === 'backend' || call.args[0] === 'lsjson' && call.args[1] === 'shoutstream:' || call.args[0] === 'copyto' && call.args[2].startsWith('shoutstream:'));
    const source = context.calls.filter(call => call.args.some(arg => arg.startsWith('rayan-drive:')));
    assert.ok(destination.length >= 4);
    assert.ok(source.length >= 3);
    assert.ok(destination.every(call => call.args[call.args.indexOf('--ca-cert') + 1] === caFile));
    assert.ok(source.every(call => !call.args.includes('--ca-cert')));
    assert.ok(context.calls.filter(call => call.args[0] === 'version' || call.binary.endsWith('ffprobe')).every(call => !call.args.includes('--ca-cert')));
  } finally { await context.close(); }
});

test('unverified or writable destination CA files are rejected before any tool can contact a remote', async () => {
  const context = await harness();
  try {
    const caFile = path.join(context.folder, 'untrusted-ca.pem');
    const pem = await readFile(new URL('../../../deployment/broadcast/public-ca/letsencrypt-yr2-chain.pem', import.meta.url), 'utf8');
    const first = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)[0];
    const bytes = Buffer.from(new X509Certificate(first).raw);
    bytes[bytes.length - 1] ^= 1;
    const altered = `-----BEGIN CERTIFICATE-----\n${bytes.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----`;
    await writeFile(caFile, pem.replace(first, altered), { mode: 0o600 });
    await assert.rejects(() => runSync({ ...context.value, destinationCaFile: caFile }, { run: context.run, now: () => now }));
    assert.equal(context.calls.length, 0);
    await writeFile(caFile, pem); await chmod(caFile, 0o666);
    await assert.rejects(() => runSync({ ...context.value, destinationCaFile: caFile }, { run: context.run, now: () => now }), { message: 'trusted_destination_ca_file_required' });
    assert.equal(context.calls.length, 0);
    assert.throws(() => validateConfig(config({ destinationCaFile: 'relative-ca.pem' })), /invalid_destination_ca_file/);
    assert.throws(() => validateConfig(config({ destinationProtocol: 'sftp', destinationCaFile: caFile })), /invalid_destination_ca_file/);
  } finally { await context.close(); }
});

test('child tools cannot inherit global custom trust or remote configuration environment overrides', async () => {
  const names = ['SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS', 'RCLONE_FTP_NO_CHECK_CERTIFICATE', 'RCLONE_CONFIG_SHOUTSTREAM_HOST'];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  try {
    for (const name of names) process.env[name] = 'untrusted-test-override';
    const result = await executeTool(process.execPath, ['-p', `JSON.stringify(${JSON.stringify(names)}.filter(name => process.env[name]))`]);
    assert.deepEqual(JSON.parse(result), []);
  } finally { for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name]; } }
});

test('tool failures expose only a fixed category without provider details, filenames or command arguments', async () => {
  assert.equal(toolFailureClass({ stderr: '550 PRIVATE_RECORDING not found' }), 'not_found');
  assert.equal(toolFailureClass({ stderr: 'x509 PRIVATE_HOST certificate expired' }), 'tls');
  assert.equal(toolFailureClass({ stderr: '530 Login incorrect PRIVATE_PASSWORD' }), 'authentication');
  assert.equal(toolFailureClass({ stderr: 'PRIVATE_PROVIDER_FAILURE' }), 'unknown');
  assert.equal(toolFailureClass({ code: 8, stderr: 'max transfer limit reached as set by --max-transfer PRIVATE_FILE' }), 'transfer_limit');
  assert.equal(toolFailureClass({ stderr: 'storagequotaexceeded PRIVATE_FILE' }), 'quota');
  assert.deepEqual(toolFailureHints({ stderr: 'PRIVATE_FILE corrupted on transfer: sizes differ src(PRIVATE_SOURCE) 100 vs dst(PRIVATE_DESTINATION) 90' }), ['size_mismatch']);
  await assert.rejects(() => executeTool(process.execPath, ['-e', 'process.stderr.write("550 PRIVATE_RECORDING not found"); process.exit(1)']), error => {
    assert.equal(error.message, 'rclone_command_failed');
    assert.equal(error.failureClass, 'not_found');
    assert.equal(error.failureExitCode, 1);
    assert.deepEqual(error.failureHints, ['ftp_permission']);
    assert.equal(JSON.stringify(error).includes('PRIVATE_'), false);
    assert.equal(error.stderr, undefined);
    assert.equal(error.cmd, undefined);
    return true;
  });
});
