#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { buildLibraryRemoteConfig } from './drive-oauth.mjs';
import { executeTool } from './sync.mjs';

export const HANDOVER_FOLDER_ID = '1W4Y6QFhKE1uco3gQQo6PDPdhbqNCTieM';
export const HANDOVER_FILES = Object.freeze(['RayanFM_Broadcast_Setup.zip', 'START_HERE.txt', 'VERSION.txt', 'Rayan_FM_Google_Drive_MediaCP_Broadcasting_Proposal.md']);
const PROPOSAL = 'docs/plans/Rayan_FM_Google_Drive_MediaCP_Broadcasting_Proposal.md';
const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const REMOTE = 'rayan-handover';
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 20 * 1024 * 1024;
const exec = promisify(execFile);
const fail = code => { throw new Error(code); };
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const md5 = value => createHash('md5').update(value).digest('hex');
const FAILURE_CODES = new Set([
  'handover_ambiguous_remote_file', 'handover_archive_failed', 'handover_checkout_commit_mismatch',
  'handover_invalid_oauth', 'handover_invalid_output', 'handover_invalid_remote_file',
  'handover_invalid_remote_inventory', 'handover_invalid_status', 'handover_manual_main_gate_required',
  'handover_oauth_required', 'handover_package_file_too_large', 'handover_package_sources_missing',
  'handover_package_too_large', 'handover_pinned_rclone_required', 'handover_private_runner_required',
  'handover_private_key_material', 'handover_publish_failed', 'handover_remote_identity_changed',
  'handover_remote_verification_failed', 'handover_runner_temp_required', 'handover_source_commit_required',
]);
const failureCode = error => FAILURE_CODES.has(error?.message) ? error.message : 'handover_publish_failed';
const DEPLOYMENT_FILES = new Set([
  'README.md', 'START_HERE.txt', 'TRANSFER_MONITOR.md', 'implementation-status.json', 'rayan-broadcast-sync.service',
  'rayan-broadcast-sync.timer', 'rclone.example.conf', 'sync.example.json',
  'public-ca/chain-metadata.json', 'public-ca/letsencrypt-yr2-chain.pem',
  'templates/media-inventory.csv', 'templates/playlist-mappings.csv', 'templates/schedule-template.csv',
]);

/** No credentials, arbitrary workflows, audio, environment files or untracked files enter the package. */
export function isHandoverPackageFile(relative) {
  if (typeof relative !== 'string' || relative.includes('\\') || relative.split('/').some(part => !part || part === '.' || part === '..')) return false;
  return relative === PROPOSAL || relative === 'shared/broadcast-monitor.mjs'
    || ['.github/workflows/broadcast-sync.yml', '.github/workflows/broadcast-handover.yml'].includes(relative)
    || /^scripts\/broadcast\/[A-Za-z0-9][A-Za-z0-9_-]*\.mjs$/.test(relative)
    || /^tests\/integration\/broadcast\/[A-Za-z0-9][A-Za-z0-9_-]*\.test\.mjs$/.test(relative)
    || relative.startsWith('deployment/broadcast/') && DEPLOYMENT_FILES.has(relative.slice('deployment/broadcast/'.length));
}

async function zipDirectory(directory, destination, { signal } = {}) {
  const env = Object.fromEntries(['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR'].filter(key => process.env[key]).map(key => [key, process.env[key]]));
  try {
    await exec('/usr/bin/zip', ['-q', '-r', destination, '.'], { cwd: directory, env, signal, timeout: 300_000, maxBuffer: 1024 * 1024, encoding: 'utf8' });
    await exec('/usr/bin/unzip', ['-tq', destination], { env, signal, timeout: 300_000, maxBuffer: 1024 * 1024, encoding: 'utf8' });
  } catch { fail('handover_archive_failed'); }
}

function parse(text, code) {
  try { return JSON.parse(text); } catch { fail(code); }
}

/** A manual, main-only publisher scoped to the station's documents folder. */
export async function runHandoverPublish(env = process.env, {
  run = executeTool, zip = zipDirectory, repositoryRoot = REPOSITORY_ROOT, now = () => Date.now(),
} = {}) {
  const sourceCommit = env.GITHUB_SHA;
  const report = { uploadedCount: 0, sourceCommit: sha(sourceCommit) ? sourceCommit : null, allSizesVerified: false, allMd5Verified: false, existingIdsPreserved: false };
  let privateDirectory, ownedDirectory = false;
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 12 * 60 * 1000);
  deadline.unref();
  try {
    if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || env.GITHUB_REF !== 'refs/heads/main' || env.BROADCAST_HANDOVER_PUBLISH_ALLOWED !== 'true') fail('handover_manual_main_gate_required');
    if (!sha(sourceCommit)) fail('handover_source_commit_required');
    if (typeof env.RUNNER_TEMP !== 'string' || !path.isAbsolute(env.RUNNER_TEMP) || path.resolve(env.RUNNER_TEMP) === path.parse(env.RUNNER_TEMP).root) fail('handover_runner_temp_required');
    if (typeof env.BROADCAST_DRIVE_LIBRARY_OAUTH !== 'string' || env.BROADCAST_DRIVE_LIBRARY_OAUTH.length > 1_048_576) fail('handover_oauth_required');
    const credentials = parse(env.BROADCAST_DRIVE_LIBRARY_OAUTH, 'handover_invalid_oauth');
    const configText = buildLibraryRemoteConfig(credentials, HANDOVER_FOLDER_ID, REMOTE);
    const temporaryRoot = await realpath(env.RUNNER_TEMP);
    const rootInfo = await lstat(temporaryRoot);
    if (!rootInfo.isDirectory() || typeof process.getuid === 'function' && rootInfo.uid !== process.getuid()) fail('handover_private_runner_required');
    privateDirectory = path.join(temporaryRoot, 'rayan-broadcast-handover-private');
    await mkdir(privateDirectory, { mode: 0o700 });
    ownedDirectory = true;
    const config = path.join(privateDirectory, 'rclone.conf');
    await writeFile(config, configText, { mode: 0o600, flag: 'wx' });
    const binary = path.join(temporaryRoot, 'rayan-broadcast-tools', 'rclone');
    const binaryInfo = await lstat(binary);
    if (!binaryInfo.isFile() || binaryInfo.isSymbolicLink() || (binaryInfo.mode & 0o022) !== 0 || typeof process.getuid === 'function' && binaryInfo.uid !== process.getuid()) fail('handover_pinned_rclone_required');
    const tool = (file, args) => run(file, args, { signal: controller.signal });
    const git = args => tool('/usr/bin/git', ['-C', repositoryRoot, ...args]);
    if ((await git(['rev-parse', 'HEAD'])).trim() !== sourceCommit) fail('handover_checkout_commit_mismatch');
    const paths = (await git(['ls-tree', '-r', '--name-only', sourceCommit, '--', '.github/workflows/broadcast-sync.yml', '.github/workflows/broadcast-handover.yml', 'deployment/broadcast', 'scripts/broadcast', 'tests/integration/broadcast', 'shared/broadcast-monitor.mjs', PROPOSAL])).split(/\r?\n/).filter(isHandoverPackageFile);
    if (paths.length > 250 || new Set(paths).size !== paths.length || [PROPOSAL, 'deployment/broadcast/START_HERE.txt', 'deployment/broadcast/implementation-status.json', 'shared/broadcast-monitor.mjs', '.github/workflows/broadcast-sync.yml', '.github/workflows/broadcast-handover.yml'].some(relative => !paths.includes(relative))) fail('handover_package_sources_missing');
    const packageDirectory = path.join(privateDirectory, 'package');
    const outputsDirectory = path.join(privateDirectory, 'outputs');
    await mkdir(packageDirectory, { mode: 0o700 });
    await mkdir(outputsDirectory, { mode: 0o700 });
    let total = 0;
    for (const relative of paths) {
      let content = await git(['show', `${sourceCommit}:${relative}`]);
      if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_FILE_BYTES) fail('handover_package_file_too_large');
      if (/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[ \t]*\r?\n/.test(content)) fail('handover_private_key_material');
      if (relative === 'deployment/broadcast/implementation-status.json') {
        const status = parse(content, 'handover_invalid_status');
        if (!status || typeof status !== 'object' || Array.isArray(status)) fail('handover_invalid_status');
        status.handover = { driveFolderId: HANDOVER_FOLDER_ID, files: HANDOVER_FILES, packageSourceCommit: sourceCommit, privateCredentialsIncluded: false, uploadReadback: 'Built before upload; remote verification is recorded by the publishing workflow.', refreshStatus: 'Built before upload from the source commit recorded here.' };
        content = JSON.stringify(status, null, 2) + '\n';
      }
      total += Buffer.byteLength(content);
      if (total > MAX_PACKAGE_BYTES) fail('handover_package_too_large');
      const destination = path.join(packageDirectory, relative);
      await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
      await writeFile(destination, content, { mode: 0o600, flag: 'wx' });
      if (relative === 'deployment/broadcast/START_HERE.txt') await writeFile(path.join(outputsDirectory, HANDOVER_FILES[1]), content, { mode: 0o600, flag: 'wx' });
      if (relative === PROPOSAL) await writeFile(path.join(outputsDirectory, HANDOVER_FILES[3]), content, { mode: 0o600, flag: 'wx' });
    }
    const version = `RAYAN FM BROADCAST HANDOVER\nSource commit: ${sourceCommit}\nBuilt: ${new Date(now()).toISOString()}\nDestination: 05_Documents_and_Schedules\nPrivate credentials included: false\nBuilt before upload; the publishing workflow records remote size, MD5 and existing-file identity verification.\n`;
    await writeFile(path.join(packageDirectory, 'VERSION.txt'), version, { mode: 0o600, flag: 'wx' });
    await writeFile(path.join(outputsDirectory, HANDOVER_FILES[2]), version, { mode: 0o600, flag: 'wx' });
    await zip(packageDirectory, path.join(outputsDirectory, HANDOVER_FILES[0]), { signal: controller.signal });
    const base = ['--config', config, '--drive-root-folder-id', HANDOVER_FOLDER_ID, '--drive-skip-shortcuts', '--drive-skip-gdocs', '--contimeout', '20s', '--timeout', '90s', '--retries', '2', '--low-level-retries', '2', '--transfers', '1', '--checkers', '1', '--stats', '0', '--log-level', 'ERROR'];
    const drive = args => tool(binary, [...args, ...base]);
    const inventory = parse(await drive(['lsjson', `${REMOTE}:`, '--hash', '--hash-type', 'MD5', '--no-mimetype']), 'handover_invalid_remote_inventory');
    if (!Array.isArray(inventory) || inventory.length > 10_000) fail('handover_invalid_remote_inventory');
    const previous = new Map();
    for (const name of HANDOVER_FILES) {
      const matches = inventory.filter(item => typeof item?.Path === 'string' && item.Path.toLowerCase() === name.toLowerCase());
      if (matches.length > 1 || matches.length && (matches[0].Path !== name || matches[0].IsDir !== false || typeof matches[0].ID !== 'string' || !matches[0].ID)) fail('handover_ambiguous_remote_file');
      if (matches.length) previous.set(name, matches[0].ID);
    }
    for (const name of HANDOVER_FILES) {
      const local = path.join(outputsDirectory, name), info = await lstat(local);
      if (!info.isFile() || info.isSymbolicLink() || info.size < 1 || info.size > MAX_PACKAGE_BYTES) fail('handover_invalid_output');
      const expected = { size: info.size, md5: md5(await readFile(local)) };
      await drive(['copyto', local, `${REMOTE}:${name}`]);
      const uploaded = parse(await drive(['lsjson', `${REMOTE}:${name}`, '--stat', '--hash', '--hash-type', 'MD5']), 'handover_invalid_remote_file');
      if (uploaded.IsDir !== false || uploaded.Size !== expected.size || (uploaded.Hashes?.MD5 || uploaded.Hashes?.md5)?.toLowerCase() !== expected.md5 || typeof uploaded.ID !== 'string' || !uploaded.ID) fail('handover_remote_verification_failed');
      if (previous.has(name) && uploaded.ID !== previous.get(name)) fail('handover_remote_identity_changed');
      report.uploadedCount += 1;
    }
    report.allSizesVerified = true; report.allMd5Verified = true; report.existingIdsPreserved = true;
    return report;
  } catch (error) {
    throw Object.assign(new Error(failureCode(error)), { report });
  } finally {
    clearTimeout(deadline);
    if (ownedDirectory) await rm(privateDirectory, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  runHandoverPublish().then(report => console.log(JSON.stringify(report))).catch(error => {
    console.error(JSON.stringify({ ...(error.report || { uploadedCount: 0, sourceCommit: null, allSizesVerified: false, allMd5Verified: false, existingIdsPreserved: false }), error: failureCode(error) }));
    process.exitCode = 1;
  });
}
