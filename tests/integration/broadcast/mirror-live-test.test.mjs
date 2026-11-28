import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runMirrorLiveTest, validateFixturePrefix } from '../../../scripts/broadcast/mirror-live-test.mjs';

const template = JSON.parse(await readFile(new URL('../../../deployment/broadcast/sync.example.json', import.meta.url), 'utf8'));
const config = { ...template, inventoryRootVerified: true, libraryRemote: 'rayan-library', libraryFolderId: '19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV' };
const prefix = 'Connection_Tests/Mirror_Validation_abcdef123456';

test('live verification can address only a separately named fixture directory', () => {
  assert.equal(validateFixturePrefix(prefix), prefix);
  for (const invalid of ['', 'Connection_Tests', 'Music/Mirror_Validation_abcdef', 'Connection_Tests/RayanFM_Connection_Test.mp3', 'Connection_Tests/Mirror_Validation_abcdef/child', 'Connection_Tests/Mirror_Validation_../outside', '../Connection_Tests/Mirror_Validation_abcdef']) {
    assert.throws(() => validateFixturePrefix(invalid));
  }
});

test('live verification requires apply and a verified full root before any private tool can run', async () => {
  let calls = 0;
  const options = { prefix, run: async () => { calls += 1; }, mirror: async () => { calls += 1; } };
  await assert.rejects(() => runMirrorLiveTest(config, options), /mirror_live_test_requires_apply/);
  await assert.rejects(() => runMirrorLiveTest({ ...config, inventoryRootVerified: false }, { ...options, apply: true }), /whole_library_inventory_not_verified/);
  assert.equal(calls, 0);
});

test('a conflicting real-library preflight stops fixture creation and passes its mutation scope to the mirror', async () => {
  let toolCalls = 0;
  await assert.rejects(() => runMirrorLiveTest(config, {
    apply: true, prefix,
    run: async () => { toolCalls += 1; },
    mirror: async (value, options) => {
      assert.equal(value.libraryFolderId, config.libraryFolderId);
      assert.equal(options.apply, false);
      assert.equal(options.allowedMutationPrefix, prefix);
      return { status: 'conflicts', conflicts: [{ reason: 'PRIVATE_STATION_RECORDING' }] };
    },
  }), /mirror_fixture_preflight_failed/);
  assert.equal(toolCalls, 0);
});

test('a pre-existing fixture or authentication failure cannot be mistaken for an empty destination', async () => {
  const preflight = async () => ({ status: 'dry-run-complete', conflicts: [] });
  const calls = [];
  await assert.rejects(() => runMirrorLiveTest(config, {
    apply: true, prefix, mirror: preflight,
    run: async (binary, args) => { calls.push(args); return JSON.stringify({ IsDir: true }); },
  }), /mirror_fixture_already_exists/);
  assert.ok(calls.every(args => args[0] === 'lsjson'));
  await assert.rejects(() => runMirrorLiveTest(config, {
    apply: true, prefix, mirror: preflight,
    run: async () => { throw Object.assign(new Error('rclone_command_failed'), { failureClass: 'authentication' }); },
  }), /rclone_command_failed/);
});

test('fixture upload failures retain safe diagnostics without exposing provider details', async () => {
  const stateDirectory = await mkdtemp(path.join(os.tmpdir(), 'rayan-mirror-diagnostics-'));
  const providerDetail = 'PRIVATE_PROVIDER_PATH_AND_TOKEN';
  const calls = [];
  try {
    await assert.rejects(() => runMirrorLiveTest({ ...config, stateDirectory }, {
      apply: true, prefix,
      mirror: async () => ({ status: 'dry-run-complete', conflicts: [] }),
      run: async (binary, args) => {
        calls.push({ binary, args });
        if (args[0] === 'lsjson') throw Object.assign(new Error('rclone_command_failed'), { failureClass: 'not_found', failureExitCode: 3 });
        if (path.basename(binary) === 'ffmpeg') {
          await writeFile(args.at(-1), Buffer.from('fixture audio payload'));
          return '';
        }
        assert.equal(args[0], 'copyto');
        throw Object.assign(new Error('rclone_command_failed'), {
          failureClass: 'connection',
          failureHints: ['ftp_data_connection', providerDetail],
          failureExitCode: 5,
          stderr: providerDetail,
          stdout: providerDetail,
          remotePath: providerDetail,
        });
      },
    }), error => {
      assert.equal(error.message, 'rclone_command_failed');
      assert.equal(error.report.failureClass, 'connection');
      assert.deepEqual(error.report.failureHints, ['ftp_data_connection']);
      assert.equal(error.report.failureExitCode, 5);
      assert.deepEqual(error.report.verification, {
        passed: false, checksPassed: 0, testFilesCleanedUp: false, step: 'upload_drive_fixture',
      });
      assert.equal(JSON.stringify(error.report).includes(providerDetail), false);
      assert.equal(error.stderr, undefined);
      return true;
    });
    assert.equal(calls.filter(call => call.args[0] === 'copyto').length, 1);
    assert.equal(calls.some(call => ['touch', 'deletefile', 'moveto'].includes(call.args[0])), false);
  } finally {
    await rm(stateDirectory, { recursive: true, force: true });
  }
});

test('fixture timestamps use the UTC format supported by the deployed rclone release', async () => {
  const stateDirectory = await mkdtemp(path.join(os.tmpdir(), 'rayan-mirror-timestamp-'));
  let touched = false;
  try {
    await assert.rejects(() => runMirrorLiveTest({ ...config, stateDirectory }, {
      apply: true, prefix, now: () => Date.parse('2026-11-28T12:00:00.123Z'),
      mirror: async () => ({ status: 'dry-run-complete', conflicts: [] }),
      run: async (binary, args) => {
        if (args[0] === 'lsjson') throw Object.assign(new Error('rclone_command_failed'), { failureClass: 'not_found' });
        if (path.basename(binary) === 'ffmpeg') {
          await writeFile(args.at(-1), Buffer.from('fixture audio payload'));
          return '';
        }
        if (args[0] === 'copyto') return '';
        assert.equal(args[0], 'touch');
        assert.equal(args[args.indexOf('--timestamp') + 1], '2026-11-28T11:50:00');
        touched = true;
        throw new Error('fixture_timestamp_checked');
      },
    }), error => {
      assert.equal(error.message, 'fixture_timestamp_checked');
      assert.equal(error.report.verification.step, 'timestamp_drive_fixture');
      return true;
    });
    assert.equal(touched, true);
  } finally {
    await rm(stateDirectory, { recursive: true, force: true });
  }
});

test('abandoned fixture cleanup trashes only matching audio absent from FTP', async () => {
  const stateDirectory = await mkdtemp(path.join(os.tmpdir(), 'rayan-mirror-cleanup-'));
  const payload = Buffer.from('fixture audio payload');
  const md5 = createHash('md5').update(payload).digest('hex');
  const matching = 'Mirror_Validation_11111111-1111-4111-8111-111111111111';
  const changed = 'Mirror_Validation_22222222-2222-4222-8222-222222222222';
  const ftpPresent = 'Mirror_Validation_33333333-3333-4333-8333-333333333333';
  const extraChild = 'Mirror_Validation_44444444-4444-4444-8444-444444444444';
  const file = (directory, hash = md5) => ({ Path: `${directory}/from_drive.mp3`, IsDir: false, ID: `id-${directory}`, Size: payload.length, Hashes: { MD5: hash } });
  const inventory = [matching, changed, ftpPresent, extraChild].flatMap(directory => [
    { Path: directory, IsDir: true }, file(directory, directory === changed ? '0'.repeat(32) : md5),
  ]);
  inventory.push({ Path: `${extraChild}/Keep`, IsDir: true });
  const mutations = [];
  try {
    await assert.rejects(() => runMirrorLiveTest({ ...config, stateDirectory }, {
      apply: true, prefix,
      mirror: async () => ({ status: 'dry-run-complete', conflicts: [] }),
      run: async (binary, args) => {
        if (path.basename(binary) === 'ffmpeg') {
          await writeFile(args.at(-1), payload);
          return '';
        }
        if (args[0] === 'lsjson') {
          if (args.includes('--recursive')) return JSON.stringify(inventory);
          if (args[1] === `${config.destinationRemote}:Connection_Tests/${ftpPresent}`) return JSON.stringify({ IsDir: true });
          if (args[1] === `${config.libraryRemote}:Connection_Tests/${matching}/from_drive.mp3`) return JSON.stringify(file(matching));
          throw Object.assign(new Error('rclone_command_failed'), { failureClass: 'not_found' });
        }
        if (args[0] === 'copyto') throw new Error('cleanup_checked');
        mutations.push(args);
        return '';
      },
    }), /cleanup_checked/);
    assert.deepEqual(mutations.map(args => args.slice(0, 2)), [
      ['deletefile', `${config.libraryRemote}:Connection_Tests/${matching}/from_drive.mp3`],
      ['rmdir', `${config.libraryRemote}:Connection_Tests/${matching}`],
    ]);
    assert.ok(mutations[0].includes('--drive-use-trash=true'));
    assert.equal(mutations.some(args => ['purge', 'rmdirs'].includes(args[0])), false);
  } finally {
    await rm(stateDirectory, { recursive: true, force: true });
  }
});
