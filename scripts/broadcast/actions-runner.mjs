#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, appendFile, mkdir, rm, realpath } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runSync, validateConfig, validateRemoteConfig } from './sync.mjs';
import { verifyOfficialChain } from './check-ftps.mjs';
import { buildCredentialConfig, runPrivateTool } from './credentials.mjs';

const fail = code => { throw new Error(code); };
const enabled = value => value === 'true';

/** Repeat the workflow gates at execution time; dispatch values never become shell code. */
export function cloudRunMode(env) {
  if (env.BROADCAST_REF !== 'refs/heads/main') fail('main_branch_required');
  const scheduled = env.BROADCAST_EVENT_NAME === 'schedule';
  if (!scheduled && env.BROADCAST_EVENT_NAME !== 'workflow_dispatch') fail('unsupported_workflow_event');
  if (scheduled && !enabled(env.BROADCAST_SYNC_ENABLED)) fail('scheduled_copy_disabled');
  const mode = scheduled
    ? enabled(env.BROADCAST_SYNC_APPLY_ENABLED) ? 'apply' : 'dry-run'
    : env.BROADCAST_REQUESTED_MODE || 'dry-run';
  if (!['dry-run', 'apply'].includes(mode)) fail('invalid_cloud_run_mode');
  if (mode === 'apply' && !enabled(env.BROADCAST_SYNC_APPLY_ENABLED)) fail('cloud_apply_disabled');
  if (mode === 'apply' && !enabled(env.BROADCAST_MEDIA_ROOT_VERIFIED)) fail('whole_library_inventory_not_verified');
  return mode;
}

const safeError = error => /^[a-z0-9_]+$/.test(error?.message) ? error.message : 'cloud_sync_failed';
const finiteCount = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

/** Accept one credential format only; missing split inputs must not fall back silently. */
export function cloudCredentialFormat(env) {
  const names = ['BROADCAST_RCLONE_CONFIG', 'BROADCAST_DRIVE_SERVICE_ACCOUNT', 'BROADCAST_FTP_USERNAME', 'BROADCAST_FTP_PASSWORD'];
  if (names.some(name => env[name] !== undefined && typeof env[name] !== 'string')) fail('invalid_private_credential_input');
  const combined = !!env.BROADCAST_RCLONE_CONFIG?.trim();
  const parts = names.slice(1).map(name => !!env[name]?.length);
  if (combined && parts.some(Boolean)) fail('ambiguous_broadcast_credentials');
  if (parts.some(Boolean) && !parts.every(Boolean)) fail('incomplete_broadcast_credentials');
  if (parts.every(Boolean)) {
    if (env.BROADCAST_DRIVE_SERVICE_ACCOUNT.length > 1_048_576) fail('invalid_private_credential_input');
    return 'split';
  }
  if (!combined || env.BROADCAST_RCLONE_CONFIG.length > 1_048_576) fail('private_rclone_secret_required');
  return 'combined';
}

/** Logs contain aggregate status only. Per-file inventories and credentials stay on the ephemeral runner. */
export function cloudSummary(report, error) {
  return {
    serviceId: 332,
    status: error ? 'failed' : report?.status || 'unknown',
    ...(error ? { error: safeError(error) } : {}),
    mode: report?.mode || 'unknown',
    uploadedFiles: finiteCount(report?.uploaded?.length),
    plannedFiles: finiteCount(report?.plan?.selected?.length),
    deferredFiles: finiteCount(report?.plan?.deferred?.length),
    usedBytes: finiteCount(report?.plan?.usedBytes),
    pendingBytes: finiteCount(report?.plan?.pendingBytes),
    libraryFileCount: finiteCount(report?.libraryInventory?.fileCount),
    libraryRootDirectoryCount: finiteCount(report?.libraryInventory?.rootDirectoryCount),
    rootRayanFMSyncedPresent: typeof report?.libraryInventory?.expectedRootsPresent?.RayanFM_Synced === 'boolean' ? report.libraryInventory.expectedRootsPresent.RayanFM_Synced : null,
    rootZiadRahbaniPresent: typeof report?.libraryInventory?.expectedRootsPresent?.['Ziad RAHBANI'] === 'boolean' ? report.libraryInventory.expectedRootsPresent['Ziad RAHBANI'] : null,
    rootIntroPresent: typeof report?.libraryInventory?.expectedRootsPresent?.intro === 'boolean' ? report.libraryInventory.expectedRootsPresent.intro : null,
    rootOndemandPresent: typeof report?.libraryInventory?.expectedRootsPresent?.ondemand === 'boolean' ? report.libraryInventory.expectedRootsPresent.ondemand : null,
    storageWarning: typeof report?.storageWarning === 'boolean' ? report.storageWarning : typeof report?.plan?.storageWarning === 'boolean' ? report.plan.storageWarning : null,
  };
}

export async function runCloudSync({ env = process.env, sync = runSync, credentialRun = runPrivateTool, findFfprobe = () => execFileSync('which', ['ffprobe'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } = {}) {
  const mode = cloudRunMode(env);
  if (!env.RUNNER_TEMP || !path.isAbsolute(env.RUNNER_TEMP)) fail('runner_temp_required');
  const credentialFormat = cloudCredentialFormat(env);
  const temp = await realpath(env.RUNNER_TEMP);
  const directory = path.join(temp, 'rayan-broadcast-private');
  const template = JSON.parse(await readFile(new URL('../../deployment/broadcast/sync.example.json', import.meta.url), 'utf8'));
  const destinationCa = template.destinationCaFile ? await readFile(new URL('../../deployment/broadcast/public-ca/letsencrypt-yr2-chain.pem', import.meta.url), 'utf8') : null;
  if (destinationCa) verifyOfficialChain(destinationCa);
  const config = validateConfig({
    ...template,
    mediaRoot: env.BROADCAST_MEDIA_ROOT || '',
    inventoryRootVerified: enabled(env.BROADCAST_MEDIA_ROOT_VERIFIED),
    rcloneConfig: path.join(directory, 'rclone.conf'),
    rcloneBinary: path.join(temp, 'rayan-broadcast-tools', 'rclone'),
    ffprobeBinary: findFfprobe(),
    stateDirectory: path.join(directory, 'state'),
    ...(destinationCa ? { destinationCaFile: path.join(directory, 'shoutstream-ca.pem') } : {}),
  });
  let privateConfig = env.BROADCAST_RCLONE_CONFIG;
  if (credentialFormat === 'split') {
    let serviceAccount;
    try { serviceAccount = JSON.parse(env.BROADCAST_DRIVE_SERVICE_ACCOUNT); }
    catch { fail('invalid_service_account_json'); }
    privateConfig = await buildCredentialConfig({
      serviceAccount,
      ftp: { username: env.BROADCAST_FTP_USERNAME, password: env.BROADCAST_FTP_PASSWORD },
      rcloneBinary: config.rcloneBinary,
      run: credentialRun,
    });
  }
  validateRemoteConfig(privateConfig, config);
  let created = false;
  try {
    // Exclusive creation refuses a stale or unexpected workspace rather than reusing its files.
    await mkdir(directory, { mode: 0o700 });
    created = true;
    await writeFile(config.rcloneConfig, privateConfig, { mode: 0o600, flag: 'wx' });
    if (destinationCa) await writeFile(config.destinationCaFile, destinationCa, { mode: 0o600, flag: 'wx' });
    await writeFile(path.join(directory, 'sync.json'), JSON.stringify(config) + '\n', { mode: 0o600, flag: 'wx' });
    return await sync(config, { apply: mode === 'apply' });
  } finally {
    if (created) await rm(directory, { recursive: true, force: true });
  }
}

async function main() {
  let report, failure;
  try { report = await runCloudSync(); }
  catch (error) { failure = error; report = error.report; }
  const summary = cloudSummary(report, failure);
  console.log(JSON.stringify(summary));
  if (process.env.GITHUB_STEP_SUMMARY && path.isAbsolute(process.env.GITHUB_STEP_SUMMARY)) {
    const rows = Object.entries(summary).map(([key, value]) => `| ${key} | ${value ?? 'Unavailable'} |`).join('\n');
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `## Approved broadcast media copy\n\n| Field | Value |\n| --- | --- |\n${rows}\n\nPrivate credentials, per-file inventories, and staged audio are removed from the runner.\n`);
  }
  if (failure) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(() => { console.error(JSON.stringify({ serviceId: 332, status: 'failed', error: 'cloud_runner_failed' })); process.exitCode = 1; });
}
