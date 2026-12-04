#!/usr/bin/env node
// Manual, read-only retrieval of the station's six reviewed production categories.
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rm, statfs, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildLibraryRemoteConfig } from './drive-oauth.mjs';
import { executeTool, safeRelativePath, downloadTransferAllowance } from './sync.mjs';

export const CATEGORY_DOWNLOADS = Object.freeze({
  Fairuz: Object.freeze({ folderId: '1xkD4rbIwbAnJ30uFlEWIrzs6akWIBTMQ', count: 69 }),
  Modern_Tarab: Object.freeze({ folderId: '1rZo-_1fsiAkL0UAl6_l8DSyA8qGaPaED', count: 30 }),
  Mountain_Heritage: Object.freeze({ folderId: '1H_Lyrdmv3v1j4HGcrfogtuXhUgkMyyi4', count: 25 }),
  Gulf: Object.freeze({ folderId: '1wt9fNpv6zLlkmbs1eJ_GklM0_01C-Wyt', count: 20 }),
  Lebanese_Variety: Object.freeze({ folderId: '1lldwTqu8s9HqeB8XwQ4m_UGl08wA4G5s', count: 26 }),
  Classic_Tarab: Object.freeze({ folderId: '1r-5X1l77qu0fyLtEKAz-N4Q6LDtTvcPa', count: 9 }),
});
const REMOTE = 'rayan-category';
const MAX_BYTES = 1_000_000_000;
const MAX_FILE_BYTES = 500_000_000;
const fail = suffix => { throw new Error(`category_download_${suffix}`); };
const parse = text => { try { return JSON.parse(text); } catch { fail('invalid_inventory'); } };
const canonical = name => name.normalize('NFC').toLocaleLowerCase('en-US');
const identity = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const integer = value => Number.isSafeInteger(value) && value > 0;

export function planCategoryDownload(category, items) {
  if (typeof category !== 'string' || !Object.hasOwn(CATEGORY_DOWNLOADS, category)) fail('invalid_category');
  const selected = CATEGORY_DOWNLOADS[category];
  if (!Array.isArray(items) || items.length !== selected.count || items.length > 100) fail('unexpected_file_count');
  const names = new Set(), ids = new Set(), files = [];
  let bytes = 0;
  for (const item of items) {
    const name = item?.Path;
    if (typeof name !== 'string' || name.length > 1024 || name.includes('/') || name.includes('\\')
      || !/\.(?:mp3|aac)$/i.test(name) || /(?:^~|\.(?:tmp|temp|partial|part|upload|incomplete|rayan-partial)(?:\.|$))/i.test(name)) fail('invalid_file');
    try { safeRelativePath(name); } catch { fail('invalid_file'); }
    const md5 = item.Hashes?.MD5 || item.Hashes?.md5;
    if (item.IsDir !== false || !integer(item.Size) || item.Size > MAX_FILE_BYTES || !identity(item.ID)
      || typeof md5 !== 'string' || !/^[a-f0-9]{32}$/i.test(md5)
      || item.MimeType !== undefined && typeof item.MimeType !== 'string'
      || item.IsShortcut === true || item.MimeType === 'application/vnd.google-apps.shortcut'
      || item.MimeType?.startsWith('application/vnd.google-apps.')) fail('invalid_file');
    if (names.has(canonical(name)) || ids.has(item.ID)) fail('ambiguous_file');
    names.add(canonical(name)); ids.add(item.ID); bytes += item.Size;
    if (!Number.isSafeInteger(bytes) || bytes > MAX_BYTES) fail('size_limit');
    files.push({ name, id: item.ID, size: item.Size, md5: md5.toLowerCase() });
  }
  files.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return { category, folderId: selected.folderId, files, bytes };
}

async function md5File(file) {
  const hash = createHash('md5');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function runCategoryDownload(env = process.env, { run = executeTool, now = () => Date.now() } = {}) {
  let privateDirectory, outputDirectory, ownedPrivate = false, ownedOutput = false;
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 25 * 60 * 1000);
  deadline.unref();
  try {
    if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || env.GITHUB_REF !== 'refs/heads/main') fail('manual_main_required');
    if (typeof env.GITHUB_SHA !== 'string' || !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA)) fail('source_commit_required');
    const category = env.BROADCAST_DOWNLOAD_CATEGORY;
    if (typeof category !== 'string' || !Object.hasOwn(CATEGORY_DOWNLOADS, category)) fail('invalid_category');
    if (typeof env.RUNNER_TEMP !== 'string' || !path.isAbsolute(env.RUNNER_TEMP)) fail('runner_temp_required');
    const root = await realpath(env.RUNNER_TEMP), rootInfo = await lstat(root);
    if (root === path.parse(root).root || !rootInfo.isDirectory() || typeof process.getuid === 'function' && rootInfo.uid !== process.getuid()) fail('private_runner_required');
    const binary = path.join(root, 'rayan-broadcast-tools', 'rclone'), binaryInfo = await lstat(binary);
    if (!binaryInfo.isFile() || binaryInfo.isSymbolicLink() || binaryInfo.mode & 0o022
      || typeof process.getuid === 'function' && binaryInfo.uid !== process.getuid()) fail('pinned_rclone_required');
    if (typeof env.BROADCAST_DRIVE_LIBRARY_OAUTH !== 'string' || env.BROADCAST_DRIVE_LIBRARY_OAUTH.length > 1_048_576) fail('oauth_required');
    let configText;
    try { configText = buildLibraryRemoteConfig(JSON.parse(env.BROADCAST_DRIVE_LIBRARY_OAUTH), CATEGORY_DOWNLOADS[category].folderId, REMOTE); }
    catch { fail('invalid_oauth'); }
    privateDirectory = path.join(root, 'rayan-category-private');
    outputDirectory = path.join(root, 'rayan-category-download');
    await mkdir(privateDirectory, { mode: 0o700 }); ownedPrivate = true;
    await mkdir(outputDirectory, { mode: 0o700 }); ownedOutput = true;
    const payload = path.join(outputDirectory, 'payload');
    await mkdir(payload, { mode: 0o700 });
    const config = path.join(privateDirectory, 'rclone.conf');
    await writeFile(config, configText, { mode: 0o600, flag: 'wx' });
    const flags = ['--config', config, '--drive-root-folder-id', CATEGORY_DOWNLOADS[category].folderId,
      '--drive-skip-shortcuts', '--drive-skip-gdocs', '--contimeout', '20s', '--timeout', '90s',
      '--retries', '2', '--low-level-retries', '2', '--transfers', '1', '--checkers', '1', '--stats', '0', '--log-level', 'ERROR'];
    // This closure is the only remote execution path: list/stat or remote-to-local copy.
    const inventory = async () => planCategoryDownload(category, parse(await run(binary,
      ['lsjson', `${REMOTE}:`, '--hash', '--hash-type', 'MD5', ...flags], { signal: controller.signal })));
    const before = await inventory();
    const disk = await statfs(payload);
    const inFlightAllowance = Math.max(...before.files.map(file => downloadTransferAllowance(file.size) - file.size));
    if (Number(disk.bavail) * Number(disk.bsize) < before.bytes + inFlightAllowance + 64 * 1024 * 1024) fail('insufficient_disk');
    const sourceStat = async expected => {
      const item = parse(await run(binary, ['lsjson', `${REMOTE}:${expected.name}`, '--stat', '--hash', '--hash-type', 'MD5', ...flags], { signal: controller.signal }));
      const md5 = item.Hashes?.MD5 || item.Hashes?.md5;
      if (item.IsDir !== false || item.ID !== expected.id || item.Size !== expected.size || typeof md5 !== 'string'
        || md5.toLowerCase() !== expected.md5 || (item.Name || item.Path) !== expected.name || item.IsShortcut === true
        || item.MimeType?.startsWith('application/vnd.google-apps.')) fail('source_changed');
    };
    for (const file of before.files) {
      await sourceStat(file);
      const local = path.join(payload, file.name);
      await run(binary, ['copyto', `${REMOTE}:${file.name}`, local, '--ignore-existing', '--immutable', '--inplace=false',
        '--max-transfer', `${downloadTransferAllowance(file.size)}B`, '--cutoff-mode', 'HARD', '--multi-thread-streams', '0', ...flags], { signal: controller.signal });
      const copied = await lstat(local);
      if (!copied.isFile() || copied.isSymbolicLink() || copied.size !== file.size || await md5File(local) !== file.md5) fail('local_verification_failed');
      await sourceStat(file);
    }
    if (JSON.stringify(await inventory()) !== JSON.stringify(before)) fail('source_changed');
    const payloadNames = await readdir(payload);
    if (payloadNames.length !== before.files.length || payloadNames.some(name => !before.files.some(file => file.name === name))) fail('unexpected_payload');
    const receipt = { version: 1, category, sourceCommit: env.GITHUB_SHA, createdUtc: new Date(now()).toISOString(),
      files: before.files.map(({ name, size, md5 }) => ({ name, bytes: size, md5 })), totalBytes: before.bytes,
      allMd5Verified: true, remoteWrites: false };
    await writeFile(path.join(outputDirectory, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    return { category, files: before.files.length, bytes: before.bytes, allMd5Verified: true, outputDirectory };
  } catch (error) {
    if (ownedOutput) await rm(outputDirectory, { recursive: true, force: true });
    throw new Error(/^category_download_[a-z_]+$/.test(error?.message) ? error.message : 'category_download_failed');
  } finally {
    clearTimeout(deadline);
    if (ownedPrivate) await rm(privateDirectory, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCategoryDownload().then(({ outputDirectory, ...summary }) => console.log(JSON.stringify(summary)))
    .catch(error => { console.log(JSON.stringify({ status: 'failed', error: /^category_download_[a-z_]+$/.test(error?.message) ? error.message : 'category_download_failed' })); process.exitCode = 1; });
}
