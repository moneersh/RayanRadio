import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
