import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CATEGORY_DOWNLOADS, planCategoryDownload, runCategoryDownload } from '../../../scripts/broadcast/category-download.mjs';

const categories = Object.keys(CATEGORY_DOWNLOADS);
const category = categories.find(name => CATEGORY_DOWNLOADS[name].count >= 3);
const commit = 'a'.repeat(40);
const credentials = {
  client_id: '123456789012-abcdefghijklmnop.apps.googleusercontent.com',
  client_secret: 'PRIVATE_DOWNLOAD_CLIENT_SECRET',
  token: { access_token: 'PRIVATE_DOWNLOAD_ACCESS_TOKEN', refresh_token: 'PRIVATE_DOWNLOAD_REFRESH_TOKEN', token_type: 'Bearer', expiry: '2026-12-04T15:00:00Z' },
};
const secrets = [credentials.client_secret, credentials.token.access_token, credentials.token.refresh_token];
const md5 = value => createHash('md5').update(value).digest('hex');
const payload = index => Buffer.from(`Synthetic category download fixture ${index}.`);
const itemsFor = name => Array.from({ length: CATEGORY_DOWNLOADS[name].count }, (_, index) => ({
  Path: `recording-${String(index + 1).padStart(3, '0')}.${index % 2 ? 'aac' : 'mp3'}`,
  IsDir: false, Size: payload(index).length, ID: `file-${index + 1}`, Hashes: { MD5: md5(payload(index)) },
}));
const fixedFailure = error => {
  assert.match(error?.message || '', /^category_download_[a-z0-9_]+$/);
  for (const secret of secrets) assert.equal((String(error) + JSON.stringify(error)).includes(secret), false);
  return true;
};

async function fixture(options = {}) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'rayan-category-download-test-')));
  const tools = path.join(root, 'rayan-broadcast-tools');
  await mkdir(tools, { mode: 0o700 });
  await writeFile(path.join(tools, 'rclone'), 'Pinned Rclone test stub', { mode: 0o755 });
  const env = {
    GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: commit,
    BROADCAST_DOWNLOAD_CATEGORY: category, RUNNER_TEMP: root,
    BROADCAST_DRIVE_LIBRARY_OAUTH: JSON.stringify(credentials),
  };
  const items = itemsFor(category), calls = [];
  let folderReads = 0, statReads = 0, copies = 0;
  const run = async (binary, args) => {
    calls.push({ binary, args });
    assert.equal(binary, path.join(tools, 'rclone'));
    assert.ok(['lsjson', 'copyto'].includes(args[0]), 'The downloader only reads Drive and writes local payload files');
    for (const secret of secrets) assert.equal(args.some(arg => String(arg).includes(secret)), false);
    const configPath = args[args.indexOf('--config') + 1];
    assert.ok(args.includes('--config'));
    assert.equal((await lstat(configPath)).mode & 0o777, 0o600);
    assert.equal((await lstat(path.dirname(configPath))).mode & 0o777, 0o700);
    const config = await readFile(configPath, 'utf8');
    assert.ok(config.includes(credentials.token.refresh_token));
    assert.ok(config.includes(`root_folder_id = ${CATEGORY_DOWNLOADS[category].folderId}`));
    if (args[0] === 'lsjson') {
      if (!args.includes('--stat')) {
        folderReads++;
        const listed = structuredClone(items);
        if (options.finalInventoryChanged && folderReads > 1) listed[0].ID = 'different-final-file-id';
        return JSON.stringify(listed);
      }
      statReads++;
      const relative = args[1].slice(args[1].indexOf(':') + 1);
      const item = items.find(value => value.Path === relative);
      assert.ok(item, 'Only manifest members may be statted');
      const result = structuredClone(item);
      if (options.sourceChanged && statReads > 1) result.ID = 'changed-source-id';
      return JSON.stringify(result);
    }
    copies++;
    if (options.providerFailure) throw Object.assign(new Error('Provider ' + secrets.join(' ')), { stderr: secrets.join(' ') });
    const relative = args[1].slice(args[1].indexOf(':') + 1);
    const index = items.findIndex(value => value.Path === relative);
    assert.ok(index >= 0, 'Only manifest members may be downloaded');
    assert.ok(path.isAbsolute(args[2]));
    assert.ok(args[2].startsWith(root + path.sep));
    assert.equal(args[2].includes(':file-'), false);
    const data = Buffer.from(payload(index));
    if (options.corruptDownload && copies === 1) data[0] ^= 1;
    await writeFile(args[2], data, { mode: 0o600 });
    return '';
  };
  return { root, env, run, items, calls, reads: () => ({ folderReads, statReads, copies }), cleanup: () => rm(root, { recursive: true, force: true }) };
}

test('category plans expose exactly the six reviewed category folders and preserve the exact file manifest', () => {
  assert.equal(categories.length, 6);
  assert.ok(category, 'At least one reviewed category supports duplicate and total-budget fixtures');
  for (const name of categories) {
    const setting = CATEGORY_DOWNLOADS[name];
    assert.match(setting.folderId, /^[A-Za-z0-9_-]{10,200}$/);
    assert.ok(Number.isSafeInteger(setting.count) && setting.count > 0 && setting.count <= 100);
    const items = itemsFor(name), before = structuredClone(items);
    const plan = planCategoryDownload(name, items);
    assert.equal(plan.category, name);
    assert.equal(plan.folderId, setting.folderId);
    assert.equal(plan.files.length, setting.count);
    assert.equal(plan.bytes, items.reduce((sum, item) => sum + item.Size, 0));
    assert.deepEqual([...plan.files].sort((a, b) => a.name.localeCompare(b.name)), items.map(item => ({ name: item.Path, id: item.ID, size: item.Size, md5: item.Hashes.MD5 })).sort((a, b) => a.name.localeCompare(b.name)));
    assert.deepEqual(items, before, 'Planning does not alter the source inventory');
  }
  for (const name of ['../Music', 'Music', 'General', 'unknown-category', '', '__proto__']) assert.throws(() => planCategoryDownload(name, []), fixedFailure);
});

test('category planning rejects count changes, invalid metadata and strict file and batch budget violations', () => {
  const original = itemsFor(category);
  const invalid = [
    null, {}, original.slice(1), [...original, { ...original[0], Path: 'extra.mp3', ID: 'extra-id' }],
    Array.from({ length: 101 }, (_, index) => ({ ...original[0], Path: `${index}.mp3`, ID: `id-${index}` })),
  ];
  for (const value of invalid) assert.throws(() => planCategoryDownload(category, value), fixedFailure);
  for (const change of [
    { IsDir: true }, { Size: -1 }, { Size: 0 }, { Size: 1.5 }, { Size: 500_000_001 }, { ID: '' },
    { ID: 'bad\nid' }, { Hashes: {} }, { Hashes: { MD5: 'not-a-hash' } },
    { IsShortcut: true }, { MimeType: 'application/vnd.google-apps.shortcut' }, { MimeType: 42 },
  ]) {
    const items = structuredClone(original); Object.assign(items[0], change);
    assert.throws(() => planCategoryDownload(category, items), fixedFailure);
  }
  const oversizedBatch = original.map(item => ({ ...item, Size: 500_000_000 }));
  assert.throws(() => planCategoryDownload(category, oversizedBatch), fixedFailure);
});

test('category planning rejects unsafe, hidden, partial, unsupported and ambiguous names or IDs', () => {
  for (const name of ['../escape.mp3', 'nested/track.mp3', 'nested\\track.mp3', '.hidden.mp3', '.rayan-sync-access.mp3', '~track.mp3', 'track.part.mp3', 'track.tmp.mp3', 'track.rayan-partial.mp3', 'track\n.mp3', 'track.wav', '']) {
    const items = itemsFor(category); items[0].Path = name;
    assert.throws(() => planCategoryDownload(category, items), fixedFailure);
  }
  for (const names of [['a.mp3', 'A.MP3'], ['Café.mp3', 'Cafe\u0301.mp3']]) {
    const items = itemsFor(category); items[0].Path = names[0]; items[1].Path = names[1];
    assert.throws(() => planCategoryDownload(category, items), fixedFailure);
  }
  const duplicateIds = itemsFor(category); duplicateIds[1].ID = duplicateIds[0].ID;
  assert.throws(() => planCategoryDownload(category, duplicateIds), fixedFailure);
});

test('download requires manual main, immutable source revision, a reviewed category and valid private OAuth before tools run', async () => {
  const h = await fixture();
  try {
    for (const change of [
      { GITHUB_EVENT_NAME: 'push' }, { GITHUB_EVENT_NAME: 'schedule' }, { GITHUB_REF: 'refs/heads/feature' },
      { GITHUB_SHA: 'main' }, { BROADCAST_DOWNLOAD_CATEGORY: 'unknown-category' }, { RUNNER_TEMP: 'relative' },
      { BROADCAST_DRIVE_LIBRARY_OAUTH: '' }, { BROADCAST_DRIVE_LIBRARY_OAUTH: 'not-json' },
      { BROADCAST_DRIVE_LIBRARY_OAUTH: JSON.stringify({ token: { refresh_token: secrets[2] } }) },
    ]) await assert.rejects(() => runCategoryDownload({ ...h.env, ...change }, { run: h.run }), fixedFailure);
    assert.equal(h.calls.length, 0);
    await assert.rejects(() => lstat(path.join(h.root, 'rayan-category-download')), { code: 'ENOENT' });
  } finally { await h.cleanup(); }
});

test('verified download emits only exact payload files and a secret-free receipt after pre/post metadata and final folder checks', async () => {
  const h = await fixture();
  try {
    await writeFile(path.join(h.root, 'unrelated-private.txt'), secrets.join('\n'), { mode: 0o600 });
    const result = await runCategoryDownload(h.env, { run: h.run, now: () => Date.parse('2026-12-04T10:00:00Z') });
    assert.equal(result.category, category); assert.equal(result.files, h.items.length);
    assert.equal(result.bytes, h.items.reduce((sum, item) => sum + item.Size, 0));
    assert.equal(result.allMd5Verified, true);
    assert.equal(result.outputDirectory, path.join(h.root, 'rayan-category-download'));
    assert.deepEqual((await readdir(result.outputDirectory)).sort(), ['payload', 'receipt.json']);
    const payloadDirectory = path.join(result.outputDirectory, 'payload');
    assert.deepEqual((await readdir(payloadDirectory)).sort(), h.items.map(item => item.Path).sort());
    for (let index = 0; index < h.items.length; index++) assert.deepEqual(await readFile(path.join(payloadDirectory, h.items[index].Path)), payload(index));
    const receiptText = await readFile(path.join(result.outputDirectory, 'receipt.json'), 'utf8');
    assert.doesNotThrow(() => JSON.parse(receiptText));
    for (const secret of secrets) assert.equal((receiptText + JSON.stringify(result)).includes(secret), false);
    assert.ok(h.reads().folderReads >= 2, 'A fresh final folder inventory verifies the manifest is unchanged');
    assert.ok(h.reads().statReads >= h.items.length * 2, 'Each source is checked before and after download');
    assert.equal(h.reads().copies, h.items.length);
    const roots = await readdir(h.root);
    assert.equal(roots.some(name => name.includes('private') && name !== 'unrelated-private.txt'), false, 'Private configuration is removed after success');
  } finally { await h.cleanup(); }
});

test('source changes, final inventory changes, local corruption and provider failures discard all owned partial output', async () => {
  for (const options of [{ sourceChanged: true }, { finalInventoryChanged: true }, { corruptDownload: true }, { providerFailure: true }]) {
    const h = await fixture(options);
    try {
      await assert.rejects(() => runCategoryDownload(h.env, { run: h.run }), fixedFailure);
      await assert.rejects(() => lstat(path.join(h.root, 'rayan-category-download')), { code: 'ENOENT' });
      assert.deepEqual(await readdir(h.root), ['rayan-broadcast-tools'], 'Neither private credentials nor partial audio survive a failed download');
    } finally { await h.cleanup(); }
  }
});

test('a pre-existing output directory is refused without changing another run’s files', async () => {
  const h = await fixture();
  try {
    const output = path.join(h.root, 'rayan-category-download');
    await mkdir(output, { mode: 0o700 });
    await writeFile(path.join(output, 'existing-run'), 'Preserve this run', { mode: 0o600 });
    await assert.rejects(() => runCategoryDownload(h.env, { run: h.run }), fixedFailure);
    assert.equal(await readFile(path.join(output, 'existing-run'), 'utf8'), 'Preserve this run');
    assert.equal(h.reads().copies, 0);
  } finally { await h.cleanup(); }
});
