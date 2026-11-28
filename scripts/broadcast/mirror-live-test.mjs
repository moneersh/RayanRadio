import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, utimes } from 'node:fs/promises';
import path from 'node:path';
import { executeTool, safeRelativePath, TOOL_FAILURE_CLASSES, TOOL_FAILURE_HINTS } from './sync.mjs';
import { validateLibraryConfig } from './library-sync.mjs';
import { runMirrorSync } from './mirror-sync.mjs';

const fail = code => { throw new Error(code); };

export function validateFixturePrefix(prefix) {
  safeRelativePath(prefix);
  if (!/^Connection_Tests\/Mirror_Validation_[A-Za-z0-9_-]{6,80}$/.test(prefix)) fail('invalid_mirror_fixture_prefix');
  return prefix;
}

/** Uses generated test audio only; existing station recordings are never test fixtures. */
export async function runMirrorLiveTest(config, {
  apply = false,
  run = executeTool,
  mirror = runMirrorSync,
  now = () => Date.now(),
  prefix = `Connection_Tests/Mirror_Validation_${randomUUID()}`,
} = {}) {
  validateLibraryConfig(config);
  validateFixturePrefix(prefix);
  if (!apply) fail('mirror_live_test_requires_apply');
  if (!config.inventoryRootVerified) fail('whole_library_inventory_not_verified');

  const base = ['--config', config.rcloneConfig, '--contimeout', '20s', '--timeout', '90s', '--retries', '2', '--low-level-retries', '2', '--transfers', '1', '--checkers', '1', '--stats', '0', '--log-level', 'ERROR'];
  const driveRoot = `${config.libraryRemote}:`;
  const ftpRoot = `${config.destinationRemote}:${config.mediaRoot ? config.mediaRoot + '/' : ''}`;
  const command = (side, args) => run(config.rcloneBinary, [...args, ...base,
    ...(side === 'ftp' && config.destinationCaFile ? ['--ca-cert', config.destinationCaFile] : []),
    ...(side === 'drive' ? ['--drive-root-folder-id', config.libraryFolderId, '--drive-skip-shortcuts', '--drive-skip-gdocs'] : []),
  ]);
  const remote = (side, relative) => `${side === 'drive' ? driveRoot : ftpRoot}${relative}`;
  const fixturePath = relative => {
    safeRelativePath(relative);
    if (relative !== prefix && !relative.startsWith(prefix + '/')) fail('mirror_fixture_scope_violation');
    return relative;
  };
  const probe = async (side, relative) => {
    try {
      const value = JSON.parse(await command(side, ['lsjson', remote(side, relative), '--stat', ...(side === 'drive' ? ['--hash', '--hash-type', 'MD5'] : ['--no-mimetype'])]));
      return value;
    } catch (error) {
      if (error.failureClass === 'not_found' || [3, 4].includes(error.failureExitCode)) return null;
      throw error;
    }
  };
  const exists = (side, relative) => probe(side, fixturePath(relative));

  // A state/root preflight and mutation-prefix guard run before creating test data.
  const preflight = await mirror(config, { apply: false, run, now, allowedMutationPrefix: prefix });
  if (preflight.status !== 'dry-run-complete' || preflight.conflicts?.length) fail('mirror_fixture_preflight_failed');
  if (await exists('drive', prefix) || await exists('ftp', prefix)) fail('mirror_fixture_already_exists');

  const staging = await mkdtemp(path.join(config.stateDirectory, 'mirror-live-test-'));
  const audio = path.join(staging, 'validation.mp3');
  const reports = [];
  let checksPassed = 0;
  let step = 'generate_audio';
  let fixtureHash;
  const oldTime = new Date(now() - 600_000);
  // The pinned rclone accepts a UTC timestamp without a timezone suffix.
  const stamp = oldTime.toISOString().replace(/\.\d{3}Z$/, '');
  const setFixtureTime = async (side, relative) => {
    fixturePath(relative);
    await command(side, ['touch', remote(side, relative), '--timestamp', stamp]);
  };
  const synchronize = async () => {
    step = 'synchronize';
    const result = await mirror(config, { apply: true, run, now, allowedMutationPrefix: prefix });
    if (result.status !== 'complete' || result.conflicts?.length || result.plan?.deferred?.length) fail('mirror_fixture_sync_failed');
    reports.push(result);
    return result;
  };
  const assertFile = async (side, relative) => {
    step = `verify_${side}_file`;
    const file = await exists(side, relative);
    if (!file || file.IsDir !== false) fail('mirror_fixture_expected_file_missing');
    let md5 = file.Hashes?.MD5 || file.Hashes?.md5;
    if (side === 'ftp') {
      const hashes = await command('ftp', ['hashsum', 'MD5', remote('ftp', relative), '--download']);
      md5 = hashes.match(/^([a-f0-9]{32})\s/im)?.[1];
    }
    if (md5?.toLowerCase() !== fixtureHash) fail('mirror_fixture_hash_mismatch');
    checksPassed += 1;
    return file;
  };
  const assertMissing = async (side, relative) => {
    if (await exists(side, relative)) fail('mirror_fixture_old_path_remains');
    checksPassed += 1;
  };
  const moveFixture = async (side, from, to) => {
    step = `move_${side}_fixture`;
    fixturePath(from); fixturePath(to);
    if (await exists(side, to)) fail('mirror_fixture_destination_exists');
    await command(side, ['moveto', remote(side, from), remote(side, to), '--ignore-existing', '--immutable']);
    step = `timestamp_${side}_fixture`;
    await setFixtureTime(side, to);
  };
  const removeFixture = async (side, relative) => {
    fixturePath(relative);
    await assertFile(side, relative);
    await command(side, ['deletefile', remote(side, relative), ...(side === 'drive' ? ['--drive-use-trash=true'] : [])]);
  };

  try {
    await run(path.join(path.dirname(config.ffprobeBinary), 'ffmpeg'), ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '1', '-c:a', 'libmp3lame', '-b:a', '64k', '-metadata', 'title=Rayan FM mirror validation', '-y', audio]);
    await utimes(audio, oldTime, oldTime);
    fixtureHash = createHash('md5').update(await readFile(audio)).digest('hex');

    // Retire only abandoned first uploads from this test harness. They have not
    // reached FTP, contain exactly our generated audio, and go to Drive Trash.
    step = 'cleanup_preparation';
    let previous = [];
    try { previous = JSON.parse(await command('drive', ['lsjson', remote('drive', 'Connection_Tests'), '--recursive', '--hash', '--hash-type', 'MD5'])); }
    catch (error) { if (error.failureClass !== 'not_found') throw error; }
    if (!Array.isArray(previous)) fail('mirror_fixture_invalid_inventory');
    const generatedSize = (await readFile(audio)).length;
    const candidates = previous.filter(item => item.IsDir === true && /^Mirror_Validation_[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(item.Path));
    for (const directory of candidates) {
      const oldPrefix = validateFixturePrefix(`Connection_Tests/${directory.Path}`);
      const children = previous.filter(item => item.Path?.startsWith(directory.Path + '/'));
      if (children.length !== 1 || children[0].Path !== `${directory.Path}/from_drive.mp3` || children[0].IsDir !== false
        || children[0].Size !== generatedSize || (children[0].Hashes?.MD5 || children[0].Hashes?.md5) !== fixtureHash) continue;
      if (await probe('ftp', oldPrefix)) continue;
      const oldFile = `${oldPrefix}/from_drive.mp3`, fresh = await probe('drive', oldFile);
      if (!fresh || fresh.Size !== generatedSize || (fresh.Hashes?.MD5 || fresh.Hashes?.md5) !== fixtureHash || fresh.ID !== children[0].ID) fail('mirror_fixture_cleanup_changed');
      await command('drive', ['deletefile', remote('drive', oldFile), '--drive-use-trash=true']);
      await command('drive', ['rmdir', remote('drive', oldPrefix)]);
    }

    const first = `${prefix}/from_drive.mp3`;
    step = 'upload_drive_fixture';
    await command('drive', ['copyto', audio, remote('drive', first), '--ignore-existing', '--immutable']);
    step = 'timestamp_drive_fixture';
    await setFixtureTime('drive', first);
    await synchronize();
    await assertFile('ftp', first);

    const renamed = `${prefix}/renamed_in_drive.mp3`;
    await moveFixture('drive', first, renamed);
    await synchronize();
    await assertMissing('ftp', first);
    await assertFile('ftp', renamed);

    const moved = `${prefix}/Moved_By_MediaCP/renamed_in_drive.mp3`;
    await moveFixture('ftp', renamed, moved);
    await synchronize();
    await assertMissing('drive', renamed);
    await assertFile('drive', moved);

    const ftpRenamed = `${prefix}/Moved_By_MediaCP/renamed_in_mediacp.mp3`;
    await moveFixture('ftp', moved, ftpRenamed);
    await synchronize();
    await assertMissing('drive', moved);
    await assertFile('drive', ftpRenamed);

    const movedInDrive = `${prefix}/Moved_By_Drive/renamed_in_mediacp.mp3`;
    await moveFixture('drive', ftpRenamed, movedInDrive);
    await synchronize();
    await assertMissing('ftp', ftpRenamed);
    await assertFile('ftp', movedInDrive);

    await removeFixture('drive', movedInDrive);
    await synchronize();
    await assertMissing('ftp', movedInDrive);

    const second = `${prefix}/from_mediacp.mp3`;
    step = 'upload_ftp_fixture';
    await command('ftp', ['copyto', audio, remote('ftp', second), '--ignore-existing', '--immutable', '--inplace=false', '--partial-suffix', '.rayan-partial']);
    await setFixtureTime('ftp', second);
    await synchronize();
    await assertFile('drive', second);

    await removeFixture('ftp', second);
    await synchronize();
    await assertMissing('drive', second);

    // Remove only empty fixture directories; rmdirs never removes files.
    await command('drive', ['rmdirs', remote('drive', prefix)]);
    await synchronize();
    await assertMissing('ftp', prefix);
    await assertMissing('drive', prefix);

    const idle = await synchronize();
    if (idle.copied?.length || idle.moved?.length || idle.removed?.length || idle.approvedIngested?.length) fail('mirror_fixture_resurrected');
    checksPassed += 1;
    const recovered = reports.flatMap(report => report.recovered || []);
    if (recovered.length < 2) fail('mirror_fixture_recovery_not_verified');
    return {
      ...idle,
      mode: 'verify-mirror',
      copied: reports.flatMap(report => report.copied || []),
      moved: reports.flatMap(report => report.moved || []),
      removed: reports.flatMap(report => report.removed || []),
      recovered,
      verification: { passed: true, checksPassed, testFilesCleanedUp: true },
    };
  } catch (error) {
    throw Object.assign(new Error(/^[a-z0-9_]+$/.test(error?.message) ? error.message : 'mirror_live_test_failed'), {
      report: { ...error.report, status: 'failed', mode: 'verify-mirror',
        failureClass: error.report?.failureClass || (TOOL_FAILURE_CLASSES.includes(error.failureClass) ? error.failureClass : 'unknown'),
        failureHints: error.report?.failureHints || TOOL_FAILURE_HINTS.filter(hint => error.failureHints?.includes(hint)),
        failureExitCode: error.report?.failureExitCode ?? error.failureExitCode,
        copied: reports.flatMap(report => report.copied || []), moved: reports.flatMap(report => report.moved || []), removed: reports.flatMap(report => report.removed || []), recovered: reports.flatMap(report => report.recovered || []), conflicts: [], verification: { passed: false, checksPassed, testFilesCleanedUp: false, step } },
    });
  } finally { await rm(staging, { recursive: true, force: true }); }
}
