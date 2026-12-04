import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, stat, rm, access, realpath } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { generateKeyPairSync } from 'node:crypto';
import { cloudRunMode, cloudCredentialFormat, cloudSummary, runCloudSync } from '../../../scripts/broadcast/actions-runner.mjs';
import { BROADCAST_IDENTITY } from '../../../scripts/broadcast/credentials.mjs';

const env = overrides => ({ BROADCAST_REF: 'refs/heads/main', BROADCAST_EVENT_NAME: 'workflow_dispatch', BROADCAST_REQUESTED_MODE: 'dry-run', ...overrides });

test('cloud dispatch defaults to a read-only dry run and cannot apply without both operator gates', () => {
  assert.equal(cloudRunMode(env({ BROADCAST_REQUESTED_MODE: '' })), 'dry-run');
  assert.equal(cloudRunMode(env()), 'dry-run');
  assert.throws(() => cloudRunMode(env({ BROADCAST_REQUESTED_MODE: 'apply' })), /cloud_apply_disabled/);
  assert.throws(() => cloudRunMode(env({ BROADCAST_REQUESTED_MODE: 'apply', BROADCAST_SYNC_APPLY_ENABLED: 'true' })), /whole_library_inventory_not_verified/);
  assert.equal(cloudRunMode(env({ BROADCAST_REQUESTED_MODE: 'apply', BROADCAST_SYNC_APPLY_ENABLED: 'true', BROADCAST_MEDIA_ROOT_VERIFIED: 'true' })), 'apply');
});

test('scheduled copies require opt-in and choose dry run until apply and inventory verification are enabled', () => {
  const scheduled = env({ BROADCAST_EVENT_NAME: 'schedule', BROADCAST_REQUESTED_MODE: 'apply' });
  assert.throws(() => cloudRunMode(scheduled), /scheduled_copy_disabled/);
  assert.equal(cloudRunMode({ ...scheduled, BROADCAST_SYNC_ENABLED: 'true' }), 'dry-run');
  assert.throws(() => cloudRunMode({ ...scheduled, BROADCAST_SYNC_ENABLED: 'true', BROADCAST_SYNC_APPLY_ENABLED: 'true' }), /whole_library_inventory_not_verified/);
  assert.equal(cloudRunMode({ ...scheduled, BROADCAST_SYNC_ENABLED: 'true', BROADCAST_SYNC_APPLY_ENABLED: 'true', BROADCAST_MEDIA_ROOT_VERIFIED: 'true' }), 'apply');
});

test('branches, pull requests, pushes and unrecognized mode input cannot start a remote transfer', () => {
  for (const change of [{ BROADCAST_REF: 'refs/heads/feature' }, { BROADCAST_REF: 'refs/pull/1/merge' }, { BROADCAST_EVENT_NAME: 'push' }, { BROADCAST_EVENT_NAME: 'pull_request' }, { BROADCAST_REQUESTED_MODE: 'apply; echo secret' }]) {
    assert.throws(() => cloudRunMode(env({ BROADCAST_SYNC_ENABLED: 'true', BROADCAST_SYNC_APPLY_ENABLED: 'true', BROADCAST_MEDIA_ROOT_VERIFIED: 'true', ...change })));
  }
  assert.throws(() => cloudRunMode(env({ BROADCAST_REQUESTED_MODE: 'apply', BROADCAST_SYNC_APPLY_ENABLED: 'TRUE', BROADCAST_MEDIA_ROOT_VERIFIED: 'true' })), /cloud_apply_disabled/);
});

const privateConfig = `[rayan-drive]\ntype = drive\nscope = drive.readonly\nroot_folder_id = 1TsgzZ03eOBgsbxg1lh7rSvIP-Phgea5l\ntoken = SECRET_OAUTH_VALUE\n[shoutstream-ftps]\ntype = ftp\nhost = broadcast.shoutstream.co.uk\nport = 2121\nexplicit_tls = true\ntls = false\nno_check_certificate = false\npass = SECRET_TRANSFER_VALUE\n`;
const splitKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const splitAccount = { type: 'service_account', project_id: 'rayan-fm-contact', private_key_id: '0123456789abcdef0123456789abcdef01234567', private_key: splitKey, client_email: BROADCAST_IDENTITY, client_id: '123456789012345678901', token_uri: 'https://oauth2.googleapis.com/token', universe_domain: 'googleapis.com' };
const splitSecrets = overrides => ({ BROADCAST_DRIVE_SERVICE_ACCOUNT: JSON.stringify(splitAccount), BROADCAST_FTP_USERNAME: 'ftp_test_only', BROADCAST_FTP_PASSWORD: 'PRIVATE_FTP_PASSWORD', ...overrides });
const libraryOAuth = {
  client_id: '1234567890-broadcast_library_client.apps.googleusercontent.com',
  client_secret: 'PRIVATE_LIBRARY_CLIENT_SECRET',
  token: { access_token: 'PRIVATE_LIBRARY_ACCESS_TOKEN', refresh_token: 'PRIVATE_LIBRARY_REFRESH_TOKEN', token_type: 'Bearer', expiry: '2026-11-28T12:00:00Z' },
};
const libraryEnv = overrides => env({
  BROADCAST_RCLONE_CONFIG: privateConfig,
  BROADCAST_LIBRARY_SYNC_ENABLED: 'true',
  BROADCAST_LIBRARY_FOLDER_ID: 'library_folder_1234567890',
  BROADCAST_DRIVE_LIBRARY_OAUTH: JSON.stringify(libraryOAuth),
  ...overrides,
});

test('combined and split credentials remain compatible while mixed, incomplete or malformed inputs fail closed', () => {
  assert.equal(cloudCredentialFormat({ BROADCAST_RCLONE_CONFIG: privateConfig }), 'combined');
  assert.equal(cloudCredentialFormat(splitSecrets()), 'split');
  assert.equal(cloudCredentialFormat({ ...splitSecrets(), BROADCAST_RCLONE_CONFIG: '' }), 'split');
  assert.throws(() => cloudCredentialFormat({ ...splitSecrets(), BROADCAST_RCLONE_CONFIG: privateConfig }), /ambiguous_broadcast_credentials/);
  for (const missing of ['BROADCAST_DRIVE_SERVICE_ACCOUNT', 'BROADCAST_FTP_USERNAME', 'BROADCAST_FTP_PASSWORD']) {
    assert.throws(() => cloudCredentialFormat(splitSecrets({ [missing]: '' })), /incomplete_broadcast_credentials/);
  }
  assert.throws(() => cloudCredentialFormat(splitSecrets({ BROADCAST_FTP_PASSWORD: 12345 })), /invalid_private_credential_input/);
});

test('split secrets become one private config inside the cloud runner without plaintext password argv or disk data', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-split-cloud-test-'));
  const privateDirectory = path.join(await realpath(folder), 'rayan-broadcast-private');
  const calls = [];
  let invoked = false;
  try {
    const result = await runCloudSync({
      env: env({ RUNNER_TEMP: folder, ...splitSecrets() }),
      findFfprobe: () => '/usr/bin/ffprobe',
      credentialRun: async (...args) => { calls.push(args); return 'Obscured_Private_Value_1234567890\n'; },
      sync: async (config, options) => {
        invoked = true;
        assert.equal(options.apply, false);
        assert.equal(config.inventoryRootVerified, false);
        assert.equal(config.approvedFolderId, '1TsgzZ03eOBgsbxg1lh7rSvIP-Phgea5l');
        const stored = await readFile(config.rcloneConfig, 'utf8');
        assert.match(stored, /scope = drive\.readonly\n/);
        assert.equal(JSON.parse(stored.split('\n').find(line => line.startsWith('service_account_credentials = ')).slice('service_account_credentials = '.length)).private_key, splitKey);
        assert.equal(stored.includes('PRIVATE_FTP_PASSWORD'), false);
        assert.equal(stored.includes('pass = Obscured_Private_Value_1234567890'), true);
        assert.equal((await stat(config.rcloneConfig)).mode & 0o777, 0o600);
        assert.equal((await readFile(path.join(privateDirectory, 'sync.json'), 'utf8')).includes('BEGIN PRIVATE KEY'), false);
        return { status: 'dry-run-complete', uploaded: [], plan: { selected: [], deferred: [], usedBytes: 100, pendingBytes: 0 } };
      },
    });
    assert.equal(invoked, true);
    assert.equal(result.status, 'dry-run-complete');
    assert.deepEqual(calls[0].slice(0, 2), [path.join(await realpath(folder), 'rayan-broadcast-tools', 'rclone'), ['obscure', '-']]);
    assert.equal(calls[0][2], 'PRIVATE_FTP_PASSWORD\n');
    assert.equal(JSON.stringify(calls[0][1]).includes('PRIVATE_'), false);
    assert.equal(calls.length, 1);
    await assert.rejects(() => access(privateDirectory));
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('invalid split credentials cannot run tools, and obscuring failures cannot expose the private input', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-invalid-split-test-'));
  let calls = 0;
  const options = { findFfprobe: () => '/usr/bin/ffprobe', credentialRun: async () => { calls += 1; throw new Error('Provider PRIVATE_FTP_PASSWORD'); }, sync: async () => { throw new Error('Must not run'); } };
  try {
    await assert.rejects(() => runCloudSync({ ...options, env: env({ RUNNER_TEMP: folder, ...splitSecrets({ BROADCAST_DRIVE_SERVICE_ACCOUNT: '{PRIVATE_KEY_INVALID_JSON' }) }) }), { message: 'invalid_service_account_json' });
    await assert.rejects(() => runCloudSync({ ...options, env: env({ RUNNER_TEMP: folder, ...splitSecrets({ BROADCAST_FTP_PASSWORD: 'bad\npassword' }) }) }), { message: 'invalid_private_ftp_credentials' });
    assert.equal(calls, 0);
    await assert.rejects(() => runCloudSync({ ...options, env: env({ RUNNER_TEMP: folder, ...splitSecrets() }) }), { message: 'ftp_password_obscuring_failed' });
    assert.equal(calls, 1);
    await assert.rejects(() => access(path.join(folder, 'rayan-broadcast-private')));
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('cloud preparation keeps secrets private, scopes the approved folder, and cleans all files after completion', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-cloud-test-'));
  const privateDirectory = path.join(await realpath(folder), 'rayan-broadcast-private');
  let invoked = false;
  const originalTlsEnvironment = { ssl: process.env.SSL_CERT_FILE, extra: process.env.NODE_EXTRA_CA_CERTS };
  try {
    const report = await runCloudSync({
      env: env({ RUNNER_TEMP: folder, BROADCAST_RCLONE_CONFIG: privateConfig }),
      findFfprobe: () => '/usr/bin/ffprobe',
      sync: async (config, options) => {
        invoked = true;
        assert.equal(options.apply, false);
        assert.equal(config.approvedFolderId, '1TsgzZ03eOBgsbxg1lh7rSvIP-Phgea5l');
        assert.equal(config.inventoryRootVerified, false);
        assert.equal(config.quotaBytes - config.reserveBytes, 9_000_000_000);
        assert.equal((await stat(privateDirectory)).mode & 0o777, 0o700);
        assert.equal((await stat(config.rcloneConfig)).mode & 0o777, 0o600);
        assert.equal(await readFile(config.rcloneConfig, 'utf8'), privateConfig);
        assert.equal(config.destinationCaFile, path.join(privateDirectory, 'shoutstream-ca.pem'));
        assert.equal(await readFile(config.destinationCaFile, 'utf8'), await readFile(new URL('../../../deployment/broadcast/public-ca/letsencrypt-yr2-chain.pem', import.meta.url), 'utf8'));
        assert.equal((await stat(config.destinationCaFile)).mode & 0o777, 0o600);
        assert.equal(config.destinationProtocol, 'ftps');
        assert.equal(Object.hasOwn(config, 'SSL_CERT_FILE'), false);
        assert.equal((await readFile(path.join(privateDirectory, 'sync.json'), 'utf8')).includes('SECRET_'), false);
        await writeFile(path.join(privateDirectory, 'staged-audio.mp3'), 'mock private media');
        return { status: 'dry-run-complete', mode: 'dry-run', uploaded: [], plan: { selected: [], deferred: [], usedBytes: 0, pendingBytes: 0 } };
      },
    });
    assert.equal(invoked, true);
    assert.equal(report.status, 'dry-run-complete');
    assert.equal(process.env.SSL_CERT_FILE, originalTlsEnvironment.ssl);
    assert.equal(process.env.NODE_EXTRA_CA_CERTS, originalTlsEnvironment.extra);
    await assert.rejects(() => access(privateDirectory));
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('missing secrets and unsafe root paths fail before running tools, and failures remove private staging', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-cloud-failure-'));
  const privateDirectory = path.join(await realpath(folder), 'rayan-broadcast-private');
  let invoked = false;
  const options = { findFfprobe: () => '/usr/bin/ffprobe', sync: async () => { invoked = true; throw new Error('Provider SECRET_OAUTH_VALUE'); } };
  try {
    await assert.rejects(() => runCloudSync({ ...options, env: env({ RUNNER_TEMP: folder }) }), /private_rclone_secret_required/);
    await assert.rejects(() => runCloudSync({ ...options, env: env({ RUNNER_TEMP: folder, BROADCAST_RCLONE_CONFIG: privateConfig, BROADCAST_MEDIA_ROOT: '../intro' }) }), /unsafe_media_path/);
    assert.equal(invoked, false);
    await assert.rejects(() => runCloudSync({ ...options, env: env({ RUNNER_TEMP: folder, BROADCAST_RCLONE_CONFIG: privateConfig }) }));
    assert.equal(invoked, true);
    await assert.rejects(() => access(privateDirectory));
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('cloud summaries retain aggregate status without credentials, provider errors or private recording names', () => {
  const report = { status: 'failed', mode: 'apply', uploaded: [{ path: 'PRIVATE_RECORDING.mp3' }], plan: { selected: [{ path: 'UNPUBLISHED_SHOW.mp3' }], deferred: ['PRIVATE_EPISODE.mp3'], usedBytes: 100, pendingBytes: 200 }, privateToken: 'SECRET_OAUTH_VALUE' };
  const summary = cloudSummary(report, new Error('Provider SECRET_OAUTH_VALUE'));
  assert.deepEqual(summary, { serviceId: 332, status: 'failed', error: 'cloud_sync_failed', mode: 'apply', uploadedFiles: 1, plannedFiles: 1, deferredFiles: 1, usedBytes: 100, pendingBytes: 200, libraryFileCount: null, libraryRootDirectoryCount: null, rootRayanFMSyncedPresent: null, rootZiadRahbaniPresent: null, rootIntroPresent: null, rootOndemandPresent: null, storageWarning: null });
  assert.equal(/PRIVATE_|UNPUBLISHED_|SECRET_/.test(JSON.stringify(summary)), false);
  assert.equal(cloudSummary(undefined, new Error('missing_secret')).storageWarning, null, 'No inventory must not masquerade as a clear storage state');
  assert.equal(cloudSummary({ ...report, plan: { ...report.plan, storageWarning: false } }).storageWarning, false);
  assert.equal(cloudSummary({ ...report, plan: { ...report.plan, storageWarning: true } }).storageWarning, true);
  assert.equal(cloudSummary({ ...report, storageWarning: true, plan: { ...report.plan, storageWarning: false } }).storageWarning, true, 'New usage observed during copying retains its warning');
});

test('cloud root comparison permits only known presence flags and aggregate counts', () => {
  const summary = cloudSummary({ libraryInventory: { fileCount: 4, rootDirectoryCount: 5, expectedRootsPresent: { RayanFM_Synced: true, 'Ziad RAHBANI': true, intro: false, ondemand: true, PRIVATE_FOLDER: true }, files: ['PRIVATE_RECORDING.mp3'] } });
  assert.equal(summary.libraryFileCount, 4);
  assert.equal(summary.libraryRootDirectoryCount, 5);
  assert.equal(summary.rootRayanFMSyncedPresent, true);
  assert.equal(summary.rootZiadRahbaniPresent, true);
  assert.equal(summary.rootIntroPresent, false);
  assert.equal(summary.rootOndemandPresent, true);
  assert.equal(JSON.stringify(summary).includes('PRIVATE_'), false);
  const invalid = cloudSummary({ libraryInventory: { fileCount: -1, rootDirectoryCount: 'PRIVATE_NAME', expectedRootsPresent: { intro: 'PRIVATE_NAME' } } });
  assert.equal(invalid.libraryFileCount, null);
  assert.equal(invalid.libraryRootDirectoryCount, null);
  assert.equal(invalid.rootIntroPresent, null);
});

test('enabled library copying requires a complete separate authorized connection before either queue can run', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-library-gates-'));
  let calls = 0;
  const options = { findFfprobe: () => '/usr/bin/ffprobe', sync: async () => { calls++; }, librarySync: async () => { calls++; }, credentialRun: async () => { calls++; } };
  try {
    for (const [change, message] of [
      [{ BROADCAST_LIBRARY_FOLDER_ID: '' }, 'library_connection_required'],
      [{ BROADCAST_DRIVE_LIBRARY_OAUTH: '' }, 'library_connection_required'],
      [{ BROADCAST_DRIVE_LIBRARY_OAUTH: 123 }, 'library_connection_required'],
      [{ BROADCAST_DRIVE_LIBRARY_OAUTH: '{PRIVATE_INVALID_JSON' }, 'invalid_library_oauth_json'],
      [{ BROADCAST_DRIVE_LIBRARY_OAUTH: JSON.stringify({ ...libraryOAuth, client_secret: 'bad\nsecret' }) }, 'invalid_library_oauth_credentials'],
      [{ BROADCAST_LIBRARY_FOLDER_ID: '1TsgzZ03eOBgsbxg1lh7rSvIP-Phgea5l' }, 'library_folder_not_configured'],
      [{ BROADCAST_RCLONE_CONFIG: privateConfig + '[rayan-library]\ntype = drive\n' }, 'duplicate_remote_config'],
    ]) {
      await assert.rejects(() => runCloudSync({ ...options, env: libraryEnv({ RUNNER_TEMP: folder, ...change }) }), { message });
      assert.equal(calls, 0);
      await assert.rejects(() => access(path.join(folder, 'rayan-broadcast-private')));
    }
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('a disabled library gate ignores pending library inputs and runs only the existing Approved queue', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-library-disabled-'));
  let libraryCalls = 0;
  try {
    const report = await runCloudSync({
      env: libraryEnv({ RUNNER_TEMP: folder, BROADCAST_LIBRARY_SYNC_ENABLED: 'false', BROADCAST_DRIVE_LIBRARY_OAUTH: '{PRIVATE_UNREADY_JSON', BROADCAST_LIBRARY_FOLDER_ID: '../unsafe' }),
      findFfprobe: () => '/usr/bin/ffprobe',
      sync: async config => {
        assert.equal(await readFile(config.rcloneConfig, 'utf8'), privateConfig);
        return { status: 'dry-run-complete', uploaded: [], plan: { selected: [], deferred: [] } };
      },
      librarySync: async () => { libraryCalls++; },
    });
    assert.equal(report.status, 'dry-run-complete');
    assert.equal(report.librarySync, undefined);
    assert.equal(libraryCalls, 0);
    await assert.rejects(() => access(path.join(folder, 'rayan-broadcast-private')));
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('both queues run sequentially with private shared configuration and one combined file/byte budget in dry-run and apply', async () => {
  for (const apply of [false, true]) {
    const folder = await mkdtemp(path.join(tmpdir(), 'rayan-library-cloud-'));
    let approvedFinished = false, approvedConfig;
    const approvedFiles = [{ path: 'PRIVATE_A.mp3', size: 400_000_000 }, { path: 'PRIVATE_B.mp3', size: 400_000_000 }];
    try {
      const report = await runCloudSync({
        env: libraryEnv({ RUNNER_TEMP: folder, BROADCAST_REQUESTED_MODE: apply ? 'apply' : 'dry-run', BROADCAST_SYNC_APPLY_ENABLED: 'true', BROADCAST_MEDIA_ROOT_VERIFIED: 'true' }),
        findFfprobe: () => '/usr/bin/ffprobe',
        sync: async (config, options) => {
          approvedConfig = config;
          assert.equal(options.apply, apply);
          const stored = await readFile(config.rcloneConfig, 'utf8');
          assert.equal(stored.includes('scope = drive.readonly\n'), true);
          assert.equal(stored.includes('[rayan-library]\ntype = drive\nscope = drive\nroot_folder_id = library_folder_1234567890\n'), true);
          assert.equal(stored.includes('PRIVATE_LIBRARY_REFRESH_TOKEN'), true);
          assert.equal((await stat(config.rcloneConfig)).mode & 0o777, 0o600);
          assert.equal((await readFile(path.join(path.dirname(config.rcloneConfig), 'sync.json'), 'utf8')).includes('PRIVATE_'), false);
          approvedFinished = true;
          return { status: apply ? 'complete' : 'dry-run-complete', mode: apply ? 'apply' : 'dry-run', uploaded: apply ? approvedFiles.map(file => ({ path: file.path, bytes: file.size })) : [], plan: { selected: approvedFiles, deferred: [], pendingBytes: 800_000_000, usedBytes: 100 }, storageWarning: false };
        },
        librarySync: async (config, options) => {
          assert.equal(approvedFinished, true);
          assert.equal(options.apply, apply);
          assert.equal(config.rcloneConfig, approvedConfig.rcloneConfig);
          assert.equal(config.stateDirectory, approvedConfig.stateDirectory);
          assert.equal(config.destinationCaFile, approvedConfig.destinationCaFile);
          assert.equal(config.libraryRemote, 'rayan-library');
          assert.equal(config.libraryFolderId, 'library_folder_1234567890');
          assert.equal(config.maximumRunBytes, 200_000_000);
          assert.equal(config.maximumFileBytes, 200_000_000);
          assert.equal(config.maximumFilesPerRun, 18);
          return { status: apply ? 'complete' : 'dry-run-complete', copied: apply ? [{ path: 'PRIVATE_IMPORTED.mp3', direction: 'to-drive', bytes: 30 }, { path: 'PRIVATE_UPLOADED.mp3', direction: 'to-ftp', bytes: 40 }] : [], plan: { selected: [{}, {}], deferred: [], skipped: [], pendingToDriveBytes: 30, pendingToFtpBytes: 40 }, storageWarning: false };
        },
      });
      const summary = cloudSummary(report);
      assert.equal(summary.status, apply ? 'complete' : 'dry-run-complete');
      assert.equal(summary.approvedStatus, apply ? 'complete' : 'dry-run-complete');
      assert.equal(summary.uploadedFiles, apply ? 2 : 0);
      assert.equal(summary.importedToDriveFiles, apply ? 1 : 0);
      assert.equal(summary.uploadedFromLibraryFiles, apply ? 1 : 0);
      assert.equal(summary.libraryPlannedFiles, 2);
      assert.equal(summary.libraryPendingToDriveBytes, 30);
      assert.equal(summary.libraryPendingToFtpBytes, 40);
      assert.equal(summary.storageWarning, false);
      assert.equal(/PRIVATE_|SECRET_/.test(JSON.stringify(summary)), false);
      await assert.rejects(() => access(path.join(folder, 'rayan-broadcast-private')));
    } finally { await rm(folder, { recursive: true, force: true }); }
  }
});

test('the library queue waits for the next run when Approved consumes the shared file or byte budget', async () => {
  for (const apply of [false, true]) for (const files of [Array.from({ length: 20 }, () => ({ size: 1 })), [{ size: 500_000_000 }, { size: 500_000_000 }]]) {
    const folder = await mkdtemp(path.join(tmpdir(), 'rayan-library-budget-'));
    let calls = 0;
    try {
      const report = await runCloudSync({
        env: libraryEnv({ RUNNER_TEMP: folder, BROADCAST_REQUESTED_MODE: apply ? 'apply' : 'dry-run', BROADCAST_SYNC_APPLY_ENABLED: 'true', BROADCAST_MEDIA_ROOT_VERIFIED: 'true' }),
        findFfprobe: () => '/usr/bin/ffprobe',
        sync: async () => ({ status: apply ? 'complete' : 'dry-run-complete', uploaded: apply ? files.map(file => ({ bytes: file.size })) : [], plan: { selected: files, deferred: [] } }),
        librarySync: async () => { calls++; },
      });
      assert.equal(report.librarySync.status, 'deferred-run-budget');
      assert.equal(calls, 0);
      const summary = cloudSummary(report);
      assert.equal(summary.importedToDriveFiles, 0);
      assert.equal(summary.libraryPlannedFiles, null, 'An uninventoried queue cannot claim there is no pending work');
    } finally { await rm(folder, { recursive: true, force: true }); }
  }
});

test('a library failure preserves completed Approved copies and partial import counts, sanitizes output and cleans private files', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-library-failure-'));
  try {
    let failure;
    try {
      await runCloudSync({
        env: libraryEnv({ RUNNER_TEMP: folder, BROADCAST_REQUESTED_MODE: 'apply', BROADCAST_SYNC_APPLY_ENABLED: 'true', BROADCAST_MEDIA_ROOT_VERIFIED: 'true' }),
        findFfprobe: () => '/usr/bin/ffprobe',
        sync: async () => ({ status: 'complete', mode: 'apply', uploaded: [{ path: 'PRIVATE_APPROVED.mp3', bytes: 100 }], plan: { selected: [{ size: 100 }], deferred: [] }, storageWarning: false }),
        librarySync: async config => {
          await writeFile(path.join(path.dirname(config.rcloneConfig), 'PRIVATE_STAGED_AUDIO.mp3'), 'private audio');
          throw Object.assign(new Error('Provider PRIVATE_LIBRARY_REFRESH_TOKEN'), { report: { status: 'failed', copied: [{ path: 'PRIVATE_IMPORTED.mp3', direction: 'to-drive', bytes: 1 }], plan: { selected: [{}], deferred: [], skipped: [{ path: 'PRIVATE_CONFLICT.mp3', reason: 'existing_path_conflict' }, { path: 'PRIVATE_UNVERIFIED.mp3', reason: 'existing_path_unverified' }] } } });
        },
      });
    } catch (error) { failure = error; }
    assert.equal(failure.message, 'cloud_sync_failed');
    assert.equal(failure.report.status, 'failed');
    assert.equal(failure.report.uploaded.length, 1);
    const summary = cloudSummary(failure.report, failure);
    assert.equal(summary.uploadedFiles, 1);
    assert.equal(summary.approvedStatus, 'complete');
    assert.equal(summary.importedToDriveFiles, 1);
    assert.equal(summary.librarySyncStatus, 'failed');
    assert.equal(summary.libraryConflictFiles, 1);
    assert.equal(summary.libraryUnverifiedFiles, 1);
    assert.equal(summary.libraryWaitingFiles, 0);
    assert.equal(summary.libraryUnknownTimestampFiles, 0);
    assert.equal(summary.libraryUnsupportedFiles, 0);
    assert.equal(summary.libraryOversizedFiles, 0);
    assert.equal(summary.storageWarning, null, 'A failed library inventory must not show a clear warning state');
    assert.equal(/PRIVATE_|SECRET_/.test(JSON.stringify(summary)), false);
    await assert.rejects(() => access(path.join(folder, 'rayan-broadcast-private')));
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('library skip reasons are visible as aggregate counts without exposing private names or provider fields', () => {
  const reasons = ['waiting_for_stable_source', 'waiting_for_stable_source', 'source_modification_time_unavailable', 'not_eligible_audio', 'file_exceeds_batch_budget'];
  const summary = cloudSummary({
    approvedStatus: 'complete',
    librarySync: { status: 'complete', copied: [], plan: { skipped: reasons.map(reason => ({ path: 'PRIVATE_RECORDING.mp3', reason, providerMessage: 'PRIVATE_PROVIDER_VALUE' })) } },
  });
  assert.equal(summary.libraryWaitingFiles, 2);
  assert.equal(summary.libraryUnknownTimestampFiles, 1);
  assert.equal(summary.libraryUnsupportedFiles, 1);
  assert.equal(summary.libraryOversizedFiles, 1);
  assert.equal(JSON.stringify(summary).includes('PRIVATE_'), false);
  const unknown = cloudSummary({ librarySync: { status: 'failed' } });
  assert.equal(unknown.libraryWaitingFiles, null);
  assert.equal(unknown.libraryUnknownTimestampFiles, null);
  assert.equal(unknown.libraryUnsupportedFiles, null);
  assert.equal(unknown.libraryOversizedFiles, null);
});

test('library failure diagnostics expose only shared allowlisted phase and failure classes', () => {
  const known = cloudSummary({ librarySync: { status: 'failed', failedPhase: 'download_from_ftp', failureClass: 'not_found', stderr: 'PRIVATE_PROVIDER_ERROR' } });
  assert.equal(known.libraryFailurePhase, 'download_from_ftp');
  assert.equal(known.libraryFailureClass, 'not_found');
  assert.equal(JSON.stringify(known).includes('PRIVATE_'), false);
  const privateValues = cloudSummary({ librarySync: { status: 'failed', failedPhase: 'PRIVATE_RECORDING.mp3', failureClass: 'PRIVATE_ACCESS_TOKEN' } });
  assert.equal(privateValues.libraryFailurePhase, null);
  assert.equal(privateValues.libraryFailureClass, null);
  assert.equal(JSON.stringify(privateValues).includes('PRIVATE_'), false);
  const missing = cloudSummary({ librarySync: { status: 'failed' } });
  assert.equal(missing.libraryFailurePhase, null);
  assert.equal(missing.libraryFailureClass, null);
});

const mirrorEnv = overrides => libraryEnv({
  BROADCAST_MIRROR_ENABLED: 'true',
  BROADCAST_MEDIA_ROOT_VERIFIED: 'true',
  ...overrides,
});
const mirrorReport = overrides => ({
  status: 'complete', mode: 'apply', serviceId: 332, initialized: true, checkpointRevision: 4,
  copied: [], moved: [], removed: [], recovered: [], conflicts: [], approvedIngested: [],
  plan: { operations: [], conflicts: [], deferred: [], skipped: [], transferFiles: 0, transferBytes: 0 },
  usedBytes: 123, storageWarning: false,
  ...overrides,
});

test('mirror initialization is explicit, main-only and independent of audio apply permission', () => {
  const initialize = mirrorEnv({ BROADCAST_REQUESTED_MODE: 'initialize', BROADCAST_MIRROR_INITIALIZE_ALLOWED: 'true', BROADCAST_SYNC_APPLY_ENABLED: 'false' });
  assert.equal(cloudRunMode(initialize), 'initialize');
  assert.throws(() => cloudRunMode({ ...initialize, BROADCAST_REF: 'refs/heads/other' }), /main_branch_required/);
  assert.throws(() => cloudRunMode({ ...initialize, BROADCAST_MIRROR_ENABLED: 'false' }), /mirror_initialization_requires_manual_mirror_mode/);
  assert.throws(() => cloudRunMode({ ...initialize, BROADCAST_MIRROR_INITIALIZE_ALLOWED: 'false' }), /mirror_initialization_disabled/);
  assert.throws(() => cloudRunMode({ ...initialize, BROADCAST_MEDIA_ROOT_VERIFIED: 'false' }), /whole_library_inventory_not_verified/);
  for (const invalid of ['TRUE', true, 1, null]) assert.throws(() => cloudRunMode({ ...initialize, BROADCAST_MIRROR_ENABLED: invalid }), /invalid_mirror_gate/);
  const scheduled = { ...initialize, BROADCAST_EVENT_NAME: 'schedule', BROADCAST_SYNC_ENABLED: 'true' };
  assert.equal(cloudRunMode(scheduled), 'dry-run', 'A scheduled event must never select initialization from a supplied input');
  assert.equal(cloudRunMode({ ...scheduled, BROADCAST_SYNC_APPLY_ENABLED: 'true' }), 'apply');
});

test('live mirror verification requires a manually requested, enabled and verified apply connection', () => {
  const verify = mirrorEnv({ BROADCAST_REQUESTED_MODE: 'verify-mirror', BROADCAST_SYNC_APPLY_ENABLED: 'true' });
  assert.equal(cloudRunMode(verify), 'verify-mirror');
  assert.throws(() => cloudRunMode({ ...verify, BROADCAST_MIRROR_ENABLED: 'false' }), /mirror_verification_requires_manual_mirror_mode/);
  assert.throws(() => cloudRunMode({ ...verify, BROADCAST_SYNC_APPLY_ENABLED: 'false' }), /cloud_apply_disabled/);
  assert.throws(() => cloudRunMode({ ...verify, BROADCAST_MEDIA_ROOT_VERIFIED: 'false' }), /whole_library_inventory_not_verified/);
  assert.equal(cloudRunMode({ ...verify, BROADCAST_EVENT_NAME: 'schedule', BROADCAST_SYNC_ENABLED: 'true' }), 'apply', 'Scheduled runs cannot create test fixtures');
});

test('a completed mirror cutover cannot silently fall back to copy-only engines', async () => {
  const production = mirrorEnv({ BROADCAST_MIRROR_REQUIRED: 'true' });
  assert.equal(cloudRunMode(production), 'dry-run');
  assert.throws(() => cloudRunMode({ ...production, BROADCAST_MIRROR_ENABLED: 'false' }), /mirror_required/);
  assert.throws(() => cloudRunMode({ ...production, BROADCAST_MIRROR_ENABLED: '' }), /mirror_required/);
  assert.throws(() => cloudRunMode({ ...production, BROADCAST_LIBRARY_SYNC_ENABLED: 'false' }), /mirror_required/);
  assert.throws(() => cloudRunMode({ ...production, BROADCAST_MIRROR_REQUIRED: 'TRUE' }), /invalid_mirror_required_gate/);
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-mirror-required-'));
  let calls = 0;
  try {
    await assert.rejects(() => runCloudSync({
      env: { ...production, RUNNER_TEMP: folder, BROADCAST_MIRROR_ENABLED: 'false' },
      sync: async () => { calls++; }, librarySync: async () => { calls++; }, mirrorSync: async () => { calls++; },
      credentialRun: async () => { calls++; }, findFfprobe: () => { calls++; return '/usr/bin/ffprobe'; },
    }), { message: 'mirror_required' });
    assert.equal(calls, 0);
    await assert.rejects(() => access(path.join(folder, 'rayan-broadcast-private')));
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('mirror mode refuses a missing library connection before either engine or credential tool can run', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-mirror-gates-'));
  let calls = 0;
  const options = { findFfprobe: () => '/usr/bin/ffprobe', sync: async () => { calls++; }, librarySync: async () => { calls++; }, mirrorSync: async () => { calls++; }, credentialRun: async () => { calls++; } };
  try {
    for (const [change, message] of [
      [{ BROADCAST_LIBRARY_SYNC_ENABLED: 'false' }, 'mirror_library_connection_required'],
      [{ BROADCAST_DRIVE_LIBRARY_OAUTH: '' }, 'library_connection_required'],
      [{ BROADCAST_LIBRARY_FOLDER_ID: '../PRIVATE_FOLDER' }, 'invalid_library_drive_remote'],
      [{ BROADCAST_MIRROR_ENABLED: 'TRUE' }, 'invalid_mirror_gate'],
    ]) {
      await assert.rejects(() => runCloudSync({ ...options, env: mirrorEnv({ RUNNER_TEMP: folder, ...change }) }), { message });
      assert.equal(calls, 0);
      await assert.rejects(() => access(path.join(folder, 'rayan-broadcast-private')));
    }
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('the tracked mirror exclusively owns Approved ingestion and library mutations in every mirror mode', async () => {
  for (const mode of ['initialize', 'dry-run', 'apply', 'verify-mirror']) {
    const folder = await mkdtemp(path.join(tmpdir(), 'rayan-mirror-engine-'));
    let oldQueueCalls = 0, mirrorCalls = 0, verificationCalls = 0;
    const action = async (config, options) => {
      assert.equal(options.apply, ['apply', 'verify-mirror'].includes(mode));
      assert.equal(options.initialize, mode === 'initialize');
      assert.equal(config.libraryFolderId, 'library_folder_1234567890');
      assert.equal(config.libraryRemote, 'rayan-library');
      assert.equal(config.inventoryRootVerified, true);
      assert.equal(config.maximumFilesPerRun, 20);
      assert.equal(config.maximumRunBytes, 1_000_000_000);
      assert.equal(config.maximumFileBytes, 500_000_000);
      const stored = await readFile(config.rcloneConfig, 'utf8');
      assert.ok(stored.includes('scope = drive.readonly\n'));
      assert.ok(stored.includes('PRIVATE_LIBRARY_REFRESH_TOKEN'));
      assert.equal((await stat(config.rcloneConfig)).mode & 0o777, 0o600);
      assert.equal((await stat(path.dirname(config.rcloneConfig))).mode & 0o777, 0o700);
      await mkdir(config.stateDirectory, { mode: 0o700 });
      await writeFile(path.join(config.stateDirectory, 'PRIVATE_CHECKPOINT.json'), 'PRIVATE_MEDIA_INVENTORY');
      return mirrorReport({ status: mode === 'initialize' ? 'baseline-complete' : mode === 'dry-run' ? 'dry-run-complete' : 'complete', mode });
    };
    try {
      const report = await runCloudSync({
        env: mirrorEnv({ RUNNER_TEMP: folder, BROADCAST_REQUESTED_MODE: mode, BROADCAST_MIRROR_INITIALIZE_ALLOWED: 'true', BROADCAST_SYNC_APPLY_ENABLED: mode === 'initialize' ? 'false' : 'true' }),
        findFfprobe: () => '/usr/bin/ffprobe',
        sync: async () => { oldQueueCalls++; throw new Error('Old Approved queue must not resurrect a removed recording'); },
        librarySync: async () => { oldQueueCalls++; throw new Error('Old copy queue must not restore a deletion'); },
        mirrorSync: async (...args) => { mirrorCalls++; return action(...args); },
        mirrorVerify: async (...args) => { verificationCalls++; return action(...args); },
      });
      assert.equal(oldQueueCalls, 0);
      assert.equal(mirrorCalls, mode === 'verify-mirror' ? 0 : 1);
      assert.equal(verificationCalls, mode === 'verify-mirror' ? 1 : 0);
      const summary = cloudSummary(report);
      assert.equal(summary.mode, mode);
      assert.equal(summary.mirrorCheckpointRevision, 4);
      assert.equal(summary.mirrorInitialized, true);
      assert.equal(summary.usedBytes, 123);
      assert.equal(summary.storageWarning, false);
      assert.equal(JSON.stringify(summary).includes('PRIVATE_'), false);
      await assert.rejects(() => access(path.join(folder, 'rayan-broadcast-private')));
    } finally { await rm(folder, { recursive: true, force: true }); }
  }
});

test('cooperative mirror budget deferral succeeds with preserved progress and aggregate recovery bytes', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-mirror-budget-'));
  const pending = { type: 'move', side: 'ftp', path: 'PRIVATE_PENDING.mp3', from: 'PRIVATE_OLD.mp3', size: 100, reason: 'run_budget' };
  try {
    const report = await runCloudSync({
      env: mirrorEnv({ RUNNER_TEMP: folder, BROADCAST_REQUESTED_MODE: 'apply', BROADCAST_SYNC_APPLY_ENABLED: 'true' }),
      findFfprobe: () => '/usr/bin/ffprobe',
      mirrorSync: async () => mirrorReport({
        status: 'deferred-run-budget',
        moved: [{ side: 'ftp', from: 'PRIVATE_COMPLETED_OLD.mp3', path: 'PRIVATE_COMPLETED.mp3' }],
        recovered: [{ path: '.rayan-sync/recovery/PRIVATE_COMPLETED.mp3' }],
        plan: { operations: [pending], deferred: [pending], transferFiles: 0, transferBytes: 0, recoveryBytes: 200 },
      }),
    });
    assert.equal(report.status, 'deferred-run-budget');
    const summary = cloudSummary(report);
    assert.equal(summary.status, 'deferred-run-budget');
    assert.equal(summary.mirrorSyncStatus, 'deferred-run-budget');
    assert.equal(summary.mirrorMovedFiles, 1);
    assert.equal(summary.mirrorRecoveryCopies, 1);
    assert.equal(summary.mirrorDeferredOperations, 1);
    assert.equal(summary.mirrorRecoveryBytes, 200);
    assert.equal(summary.mirrorTransferBytes, 0);
    assert.equal(summary.error, undefined);
    assert.equal(JSON.stringify(summary).includes('PRIVATE_'), false);
    await assert.rejects(() => access(path.join(folder, 'rayan-broadcast-private')));
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('cloud runner forwards the optional observer to normal and fixture mirror engines without logging private events', async () => {
  for (const mode of ['apply', 'verify-mirror']) {
    const folder = await mkdtemp(path.join(tmpdir(), 'rayan-mirror-observer-'));
    const events = [];
    const observe = event => events.push(event);
    let engineCalls = 0;
    const mirrorSync = async (_config, options) => {
      engineCalls++;
      assert.equal(options.observe, observe);
      await options.observe({ kind: 'operation-start', operation: { path: 'PRIVATE_RECORDING.mp3' } });
      return mirrorReport();
    };
    try {
      const report = await runCloudSync({ env: mirrorEnv({ RUNNER_TEMP: folder, BROADCAST_REQUESTED_MODE: mode, BROADCAST_SYNC_APPLY_ENABLED: 'true' }),
        findFfprobe: () => '/usr/bin/ffprobe', observe, mirrorSync,
        mirrorVerify: async (config, options) => { assert.equal(options.observe, observe); return options.mirror(config, { apply: true }); } });
      assert.equal(engineCalls, 1);
      assert.equal(events.length, 1);
      assert.equal(JSON.stringify(cloudSummary(report)).includes('PRIVATE_'), false);
    } finally { await rm(folder, { recursive: true, force: true }); }
  }
});

test('missing tracking state never falls back to the old copy queues and failed mirrors clean private data', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-mirror-missing-state-'));
  let oldCalls = 0, mirrorCalls = 0;
  try {
    await assert.rejects(() => runCloudSync({
      env: mirrorEnv({ RUNNER_TEMP: folder }), findFfprobe: () => '/usr/bin/ffprobe',
      sync: async () => { oldCalls++; }, librarySync: async () => { oldCalls++; },
      mirrorSync: async config => {
        mirrorCalls++;
        await mkdir(config.stateDirectory, { mode: 0o700 });
        await writeFile(path.join(config.stateDirectory, 'PRIVATE_PARTIAL_STATE.json'), 'PRIVATE_CHECKPOINT');
        throw Object.assign(new Error('mirror_baseline_required'), { report: mirrorReport({ status: 'failed', initialized: false }) });
      },
    }), error => {
      assert.equal(error.message, 'mirror_baseline_required');
      assert.equal(cloudSummary(error.report, error).mirrorSyncStatus, 'failed');
      return true;
    });
    assert.equal(oldCalls, 0);
    assert.equal(mirrorCalls, 1);
    await assert.rejects(() => access(path.join(folder, 'rayan-broadcast-private')));
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('mirror summaries expose file-operation counts but never private state, filenames or provider details', () => {
  const mirror = mirrorReport({
    copied: [{ side: 'drive', path: 'PRIVATE_IMPORTED.mp3' }, { side: 'ftp', path: 'PRIVATE_UPLOADED.mp3' }],
    moved: [{ side: 'ftp', from: 'PRIVATE_OLD.mp3', path: 'PRIVATE_RENAMED.mp3' }, { side: 'drive', from: 'PRIVATE_OLD_DIR/PRIVATE_RECORDING.mp3', path: 'PRIVATE_NEW_DIR/PRIVATE_RECORDING.mp3' }],
    removed: [{ side: 'drive', path: 'PRIVATE_DELETED.mp3' }, { side: 'ftp', path: 'PRIVATE_REMOVED.mp3' }],
    recovered: [{ path: '.rayan-sync/recovery/PRIVATE_BACKUP.mp3' }],
    approvedIngested: [{ path: 'PRIVATE_APPROVED.mp3', id: 'PRIVATE_FILE_ID' }],
    conflicts: [{ path: 'PRIVATE_CONFLICT.mp3', reason: 'PRIVATE_PROVIDER_DETAIL' }],
    plan: { operations: [{ path: 'PRIVATE_A.mp3' }], deferred: [{ path: 'PRIVATE_B.mp3' }], transferFiles: 2, transferBytes: 100, recoveryBytes: 50 },
    failedPhase: 'remove', failureClass: 'not_found', failureHints: ['source_open', 'PRIVATE_HINT'], failureExitCode: 4,
    verification: { passed: true, checksPassed: 8, testFilesCleanedUp: true, prefix: 'PRIVATE_FIXTURE_PREFIX' },
    privateState: { credentials: 'PRIVATE_ACCESS_TOKEN' },
  });
  const summary = cloudSummary({ status: 'complete', mode: 'apply', mirrorSync: mirror });
  assert.equal(summary.mirrorCopiedFiles, 2);
  assert.equal(summary.mirrorImportedToDriveFiles, 1);
  assert.equal(summary.mirrorUploadedToMediaCPFiles, 1);
  assert.equal(summary.mirrorDeletedFromDriveFiles, 1);
  assert.equal(summary.mirrorDeletedFromMediaCPFiles, 1);
  assert.equal(summary.mirrorMovedFiles, 2);
  assert.equal(summary.mirrorRenamedFiles, 1);
  assert.equal(summary.mirrorRecoveryCopies, 1);
  assert.equal(summary.mirrorConflictFiles, 1);
  assert.equal(summary.mirrorApprovedIngestedFiles, 1);
  assert.equal(summary.mirrorPlannedOperations, 1);
  assert.equal(summary.mirrorDeferredOperations, 1);
  assert.equal(summary.mirrorTransferBytes, 100);
  assert.equal(summary.mirrorRecoveryBytes, 50);
  assert.equal(summary.mirrorFailurePhase, 'remove');
  assert.equal(summary.mirrorFailureClass, 'not_found');
  assert.deepEqual(summary.mirrorFailureHints, ['source_open']);
  assert.equal(summary.mirrorFailureExitCode, 4);
  assert.equal(summary.mirrorVerificationPassed, true);
  assert.equal(summary.mirrorVerificationChecksPassed, 8);
  assert.equal(summary.mirrorVerificationFixturesCleanedUp, true);
  assert.equal(JSON.stringify(summary).includes('PRIVATE_'), false);
  const invalid = cloudSummary({ status: 'PRIVATE_STATUS', mode: 'PRIVATE_MODE', mirrorSync: { status: 'PRIVATE_STATUS', initialized: 'PRIVATE_VALUE', checkpointRevision: 'PRIVATE_REVISION', failedPhase: 'PRIVATE_FILENAME', failureClass: 'PRIVATE_TOKEN', failureExitCode: -1 } });
  assert.equal(invalid.status, 'unknown');
  assert.equal(invalid.mode, 'unknown');
  assert.equal(invalid.mirrorSyncStatus, 'unknown');
  assert.equal(invalid.mirrorCheckpointRevision, null);
  assert.equal(invalid.mirrorInitialized, null);
  assert.equal(invalid.mirrorFailurePhase, null);
  assert.equal(invalid.mirrorFailureClass, null);
  assert.equal(invalid.mirrorFailureExitCode, null);
  assert.equal(invalid.mirrorRecoveryBytes, null);
  assert.equal(JSON.stringify(invalid).includes('PRIVATE_'), false);
});

test('mirror precondition diagnostics expose only an allowlisted side and reason', () => {
  const condition = { side: 'drive', reason: 'identity_mismatch', path: 'PRIVATE_RECORDING.mp3', expected: 'PRIVATE_ID', actual: 'PRIVATE_OTHER_ID' };
  const summary = cloudSummary({ mirrorSync: mirrorReport({ status: 'failed', failurePrecondition: condition }) });
  assert.deepEqual(summary.mirrorFailurePrecondition, { side: 'drive', reason: 'identity_mismatch' });
  assert.equal(JSON.stringify(summary).includes('PRIVATE_'), false);
  for (const invalid of [null, {}, { side: 'PRIVATE_SIDE', reason: 'hash_mismatch' }, { side: 'drive', reason: 'PRIVATE_REASON' }, { side: ['drive'], reason: 'hash_mismatch' }]) {
    assert.equal(cloudSummary({ mirrorSync: mirrorReport({ failurePrecondition: invalid }) }).mirrorFailurePrecondition, null);
  }
});

test('mirror planned operation counts use a fixed allowlist without exposing paths or arbitrary operation types', () => {
  const expected = {
    mirrorPlannedCopyOperations: 2,
    mirrorPlannedRemoveOperations: 1,
    mirrorPlannedMoveOperations: 3,
    mirrorPlannedMkdirOperations: 4,
    mirrorPlannedRmdirOperations: 5,
    mirrorPlannedRemoveFromDriveOperations: 0,
    mirrorPlannedRemoveFromMediaCPOperations: 0,
    mirrorPlannedRmdirFromDriveOperations: 0,
    mirrorPlannedRmdirFromMediaCPOperations: 0,
    mirrorPlannedDeleteOperations: 0,
    mirrorPlannedRenameOperations: 0,
    mirrorPlannedReplaceOperations: 0,
  };
  const operations = Object.entries({ copy: 2, remove: 1, move: 3, mkdir: 4, rmdir: 5 })
    .flatMap(([type, count]) => Array.from({ length: count }, () => ({ type, path: 'PRIVATE_RECORDING.mp3', from: 'PRIVATE_SOURCE.mp3', credentials: 'PRIVATE_TOKEN' })));
  operations.push(null, 'PRIVATE_OPERATION', 1, {}, { type: 'PRIVATE_TYPE', path: 'PRIVATE_DESTINATION' }, { type: 'COPY' }, { type: ['remove'] });
  const summary = cloudSummary({ status: 'dry-run-complete', mode: 'dry-run', mirrorSync: mirrorReport({
    plan: { operations, rawInventory: 'PRIVATE_INVENTORY', mirrorPlannedCopyOperations: 'PRIVATE_OVERRIDE' },
  }) });
  const counts = value => Object.fromEntries(Object.keys(value).filter(key => key.startsWith('mirrorPlanned') && key !== 'mirrorPlannedOperations').map(key => [key, value[key]]));
  assert.deepEqual(counts(summary), expected);
  assert.equal(summary.mirrorPlannedOperations, operations.length);
  assert.equal(JSON.stringify(summary).includes('PRIVATE_'), false);
  for (const plan of [undefined, null, {}, { operations: 'PRIVATE_OPERATIONS' }, { operations: {} }]) {
    const missing = cloudSummary({ mirrorSync: mirrorReport({ plan }) });
    assert.deepEqual(counts(missing), Object.fromEntries(Object.keys(expected).map(key => [key, null])));
  }
  assert.deepEqual(counts(cloudSummary({ mirrorSync: mirrorReport() })), Object.fromEntries(Object.keys(expected).map(key => [key, 0])));
});

test('mirror pending removals expose strict side and action operation counts without private details', () => {
  const operations = [
    { type: 'remove', side: 'drive', action: 'delete' },
    { type: 'remove', side: 'ftp', action: 'replace' },
    { type: 'remove', side: 'ftp', action: 'rename' },
    { type: 'rmdir', side: 'drive', action: 'directory' },
    { type: 'rmdir', side: 'ftp', action: 'directory' },
    { type: 'rmdir', side: 'ftp', action: 'directory' },
    { type: 'copy', side: 'ftp', action: 'replace' },
    { type: 'move', side: 'drive', action: 'rename' },
    { type: 'remove', side: 'Drive', action: 'Delete' },
    { type: 'rmdir', side: ['drive'], action: ['rename'] },
    { type: ['remove'], side: 'drive', action: ['delete'] },
    { type: 'REMOVE', side: 'drive', action: 'REPLACE' },
    { type: 'PRIVATE_TYPE', side: 'PRIVATE_SIDE', action: 'PRIVATE_ACTION' },
  ].map(operation => ({ ...operation, path: 'PRIVATE_RECORDING.mp3', from: 'PRIVATE_SOURCE.mp3', credentials: 'PRIVATE_TOKEN', group: 'PRIVATE_GROUP' }));
  operations.push(null, 'PRIVATE_OPERATION', 1, {});
  const expected = {
    mirrorPlannedRemoveFromDriveOperations: 1,
    mirrorPlannedRemoveFromMediaCPOperations: 2,
    mirrorPlannedRmdirFromDriveOperations: 1,
    mirrorPlannedRmdirFromMediaCPOperations: 2,
    mirrorPlannedDeleteOperations: 1,
    mirrorPlannedRenameOperations: 2,
    mirrorPlannedReplaceOperations: 2,
  };
  const summary = cloudSummary({ status: 'dry-run-complete', mode: 'dry-run', mirrorSync: mirrorReport({
    plan: { operations, ...Object.fromEntries(Object.keys(expected).map(key => [key, 'PRIVATE_OVERRIDE'])) },
  }) });
  assert.deepEqual(Object.fromEntries(Object.keys(expected).map(key => [key, summary[key]])), expected);
  // Actions count operations, including both halves of a replacement, rather than groups or only removals.
  assert.equal(summary.mirrorPlannedCopyOperations, 1);
  assert.equal(summary.mirrorPlannedRemoveOperations, 4);
  assert.equal(summary.mirrorPlannedRmdirOperations, 4);
  assert.equal(summary.mirrorPlannedOperations, operations.length);
  assert.equal(JSON.stringify(summary).includes('PRIVATE_'), false);
});

test('conflicting or malformed mirror results fail the job with preserved aggregate progress and cleanup', async () => {
  for (const [status, message] of [['conflicts', 'mirror_conflicts'], ['failed', 'mirror_failed'], ['PRIVATE_UNKNOWN_STATUS', 'invalid_mirror_report']]) {
    const folder = await mkdtemp(path.join(tmpdir(), 'rayan-mirror-results-'));
    try {
      await assert.rejects(() => runCloudSync({
        env: mirrorEnv({ RUNNER_TEMP: folder, BROADCAST_REQUESTED_MODE: 'apply', BROADCAST_SYNC_APPLY_ENABLED: 'true' }),
        findFfprobe: () => '/usr/bin/ffprobe',
        mirrorSync: async () => mirrorReport({ status, copied: [{ side: 'ftp', path: 'PRIVATE_COMPLETED.mp3' }], conflicts: [{ path: 'PRIVATE_CONFLICT.mp3' }] }),
      }), error => {
        assert.equal(error.message, message);
        const summary = cloudSummary(error.report, error);
        assert.equal(summary.status, 'failed');
        assert.equal(summary.mirrorUploadedToMediaCPFiles, 1);
        assert.equal(summary.mirrorConflictFiles, 1);
        assert.equal(JSON.stringify(summary).includes('PRIVATE_'), false);
        return true;
      });
      await assert.rejects(() => access(path.join(folder, 'rayan-broadcast-private')));
    } finally { await rm(folder, { recursive: true, force: true }); }
  }
});
