import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, stat, rm, access, realpath } from 'node:fs/promises';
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
