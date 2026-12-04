import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HANDOVER_FILES, HANDOVER_FOLDER_ID, isHandoverPackageFile, runHandoverPublish } from '../../../scripts/broadcast/handover-publish.mjs';

const commit = 'a'.repeat(40);
const credentials = { client_id: '123456789012-abcdefghijklmnop.apps.googleusercontent.com', client_secret: 'PRIVATE_CLIENT_SECRET', token: { access_token: 'PRIVATE_ACCESS_TOKEN', refresh_token: 'PRIVATE_REFRESH_TOKEN', token_type: 'Bearer', expiry: '2026-11-28T15:00:00Z' } };
const proposal = 'docs/plans/Rayan_FM_Google_Drive_MediaCP_Broadcasting_Proposal.md';
const sources = {
  '.github/workflows/broadcast-sync.yml': 'name: Media mirror\n',
  '.github/workflows/broadcast-handover.yml': 'name: Document handover\n',
  'deployment/broadcast/START_HERE.txt': 'Station operator guide\n',
  'deployment/broadcast/implementation-status.json': JSON.stringify({ handover: { uploadReadback: 'OLD_RECEIPT' }, liveVerification: { passed: true } }),
  'deployment/broadcast/rclone.example.conf': '[example]\ntype = drive\n',
  'deployment/broadcast/TRANSFER_MONITOR.md': '# Private transfer monitor\n',
  'shared/broadcast-monitor.mjs': 'export const serviceId = 332;\n',
  'scripts/broadcast/mirror-sync.mjs': 'export const active = true;\n',
  'tests/integration/broadcast/mirror-sync.test.mjs': '// policy tests\n',
  [proposal]: '# Current proposal\n',
};
const hash = data => createHash('md5').update(data).digest('hex');

async function fixture(options = {}) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'rayan-handover-test-')));
  await mkdir(path.join(root, 'rayan-broadcast-tools'));
  await writeFile(path.join(root, 'rayan-broadcast-tools', 'rclone'), 'pinned binary stub', { mode: 0o755 });
  const env = { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: commit, BROADCAST_HANDOVER_PUBLISH_ALLOWED: 'true', RUNNER_TEMP: root, BROADCAST_DRIVE_LIBRARY_OAUTH: JSON.stringify(credentials) };
  const calls = [], uploaded = new Map(), packaged = new Map();
  const previous = HANDOVER_FILES.map((name, index) => ({ Path: name, IsDir: false, ID: `existing-${index}` }));
  const run = async (binary, args) => {
    calls.push({ binary, args });
    if (binary === '/usr/bin/git') {
      if (args.includes('rev-parse')) return options.wrongCommit ? 'b'.repeat(40) + '\n' : commit + '\n';
      if (args.includes('ls-tree')) {
        assert.ok(args.includes('shared/broadcast-monitor.mjs'), 'runner dependency must be selected for the package');
        return [...Object.keys(sources), 'deployment/broadcast/.env', 'deployment/broadcast/private-key.pem', 'scripts/broadcast/station.mp3', '.github/workflows/deploy.yml'].join('\n') + '\n';
      }
      const revision = args.at(-1);
      assert.ok(revision.startsWith(commit + ':'));
      const relative = revision.slice(41);
      assert.ok(Object.hasOwn(sources, relative), 'only explicitly allowed source files may be read');
      return options.sourceContents?.[relative] ?? sources[relative];
    }
    assert.equal(binary, path.join(root, 'rayan-broadcast-tools', 'rclone'));
    assert.equal(args[args.indexOf('--drive-root-folder-id') + 1], HANDOVER_FOLDER_ID);
    const config = args[args.indexOf('--config') + 1];
    assert.equal((await lstat(config)).mode & 0o777, 0o600);
    assert.equal((await lstat(path.dirname(config))).mode & 0o777, 0o700);
    const configText = await readFile(config, 'utf8');
    assert.ok(configText.includes(`root_folder_id = ${HANDOVER_FOLDER_ID}`));
    assert.ok(configText.includes(credentials.token.refresh_token));
    assert.equal(args.some(arg => arg.includes(credentials.token.refresh_token)), false);
    if (args[0] === 'copyto') {
      assert.equal(args.includes('--immutable'), false);
      assert.equal(args.includes('--ignore-existing'), false);
      const name = args[2].slice('rayan-handover:'.length);
      assert.ok(HANDOVER_FILES.includes(name));
      uploaded.set(name, await readFile(args[1]));
      if (options.providerFailure) throw Object.assign(new Error('PRIVATE_PROVIDER_DETAILS'), { stderr: credentials.token.refresh_token });
      return '';
    }
    assert.equal(args[0], 'lsjson');
    if (!args.includes('--stat')) return JSON.stringify(options.duplicate ? [...previous, previous[0]] : previous);
    const name = args[1].slice('rayan-handover:'.length), data = uploaded.get(name);
    return JSON.stringify({ Path: name, IsDir: false, ID: options.changedId ? 'unexpected-new-id' : previous.find(item => item.Path === name).ID, Size: data.length, Hashes: { MD5: options.badMd5 ? '0'.repeat(32) : hash(data) } });
  };
  const zip = async (directory, destination) => {
    const paths = await readdir(directory, { recursive: true });
    for (const relative of paths) {
      const local = path.join(directory, relative);
      if ((await lstat(local)).isFile()) packaged.set(relative, await readFile(local, 'utf8'));
    }
    await writeFile(destination, Buffer.from('ZIP fixture\n' + [...packaged.keys()].join('\n')));
  };
  return { root, env, run, zip, calls, uploaded, packaged, cleanup: () => rm(root, { recursive: true, force: true }) };
}

test('handover package uses a narrow source allowlist excluding private files, audio and unrelated workflows', () => {
  for (const relative of Object.keys(sources)) assert.equal(isHandoverPackageFile(relative), true);
  for (const relative of ['.env', 'deployment/broadcast/.env', 'deployment/broadcast/private-key.pem', 'deployment/broadcast/rclone.conf', 'deployment/broadcast/token.json', 'scripts/broadcast/audio.mp3', 'scripts/broadcast/private.txt', 'shared/private.mjs', '.github/workflows/deploy.yml', '../deployment/broadcast/README.md', 'scripts/broadcast/../private.mjs']) assert.equal(isHandoverPackageFile(relative), false);
});

test('handover requires explicit manual main approval and a valid immutable source commit before tools run', async () => {
  const value = await fixture();
  try {
    for (const change of [{ GITHUB_EVENT_NAME: 'push' }, { GITHUB_REF: 'refs/heads/feature' }, { BROADCAST_HANDOVER_PUBLISH_ALLOWED: 'false' }, { GITHUB_SHA: 'main' }]) await assert.rejects(() => runHandoverPublish({ ...value.env, ...change }, value), /handover_(manual_main_gate_required|source_commit_required)/);
    assert.equal(value.calls.length, 0);
    await assert.rejects(() => lstat(path.join(value.root, 'rayan-broadcast-handover-private')), { code: 'ENOENT' });
  } finally { await value.cleanup(); }
});

test('handover uploads exactly four verified documents, preserves IDs and packages current source without credentials', async () => {
  const value = await fixture();
  try {
    const report = await runHandoverPublish(value.env, value);
    assert.deepEqual(report, { uploadedCount: 4, sourceCommit: commit, allSizesVerified: true, allMd5Verified: true, existingIdsPreserved: true });
    assert.deepEqual([...value.uploaded.keys()], HANDOVER_FILES);
    const status = JSON.parse(value.packaged.get('deployment/broadcast/implementation-status.json'));
    assert.equal(status.handover.packageSourceCommit, commit);
    assert.match(status.handover.uploadReadback, /^Built before upload/);
    assert.equal(JSON.stringify(status).includes('OLD_RECEIPT'), false);
    assert.equal(value.packaged.has('.github/workflows/broadcast-handover.yml'), true);
    assert.match(value.uploaded.get('VERSION.txt').toString(), new RegExp(commit));
    assert.equal(value.uploaded.get('START_HERE.txt').toString(), sources['deployment/broadcast/START_HERE.txt']);
    const publishedText = [...value.packaged.values(), JSON.stringify(report)].join('\n');
    for (const secret of [credentials.client_secret, credentials.token.access_token, credentials.token.refresh_token]) assert.equal(publishedText.includes(secret), false);
    assert.ok([...value.packaged.keys()].every(relative => relative === 'VERSION.txt' || isHandoverPackageFile(relative)));
    assert.equal(value.calls.some(call => ['deletefile', 'purge', 'move', 'moveto', 'rmdir', 'sync'].includes(call.args[0])), false);
    await assert.rejects(() => lstat(path.join(value.root, 'rayan-broadcast-handover-private')), { code: 'ENOENT' });
  } finally { await value.cleanup(); }
});

test('remote checksum, identity and duplicate failures stop further uploads and clean private credentials', async () => {
  for (const options of [{ badMd5: true }, { changedId: true }, { duplicate: true }, { providerFailure: true }]) {
    const value = await fixture(options);
    try {
      await assert.rejects(() => runHandoverPublish(value.env, value), error => {
        assert.match(error.message, /^handover_[a-z_]+$/);
        assert.equal(error.report.allMd5Verified, false);
        assert.equal(JSON.stringify(error).includes(credentials.token.refresh_token), false);
        assert.equal(error.message.includes('PRIVATE_PROVIDER_DETAILS'), false);
        return true;
      });
      assert.ok(value.uploaded.size <= 1);
      await assert.rejects(() => lstat(path.join(value.root, 'rayan-broadcast-handover-private')), { code: 'ENOENT' });
    } finally { await value.cleanup(); }
  }
});

test('checkout mismatch and a pre-existing private directory cannot publish or destroy another run state', async () => {
  const value = await fixture({ wrongCommit: true });
  try {
    await assert.rejects(() => runHandoverPublish(value.env, value), /handover_checkout_commit_mismatch/);
    assert.equal(value.uploaded.size, 0);
    const privateDirectory = path.join(value.root, 'rayan-broadcast-handover-private');
    await mkdir(privateDirectory, { mode: 0o700 });
    await writeFile(path.join(privateDirectory, 'other-run'), 'preserve');
    await assert.rejects(() => runHandoverPublish(value.env, value), /handover_publish_failed/);
    assert.equal(await readFile(path.join(privateDirectory, 'other-run'), 'utf8'), 'preserve');
  } finally { await value.cleanup(); }
});

test('actual multiline private keys are refused while escaped documentation examples remain harmless', async () => {
  const relative = 'scripts/broadcast/mirror-sync.mjs';
  const actualKey = '-----BEGIN PRIVATE KEY-----\nPRIVATE_KEY_BODY\n-----END PRIVATE KEY-----';
  const blocked = await fixture({ sourceContents: { [relative]: actualKey } });
  try {
    await assert.rejects(() => runHandoverPublish(blocked.env, blocked), /handover_private_key_material/);
    assert.equal(blocked.uploaded.size, 0);
    await assert.rejects(() => lstat(path.join(blocked.root, 'rayan-broadcast-handover-private')), { code: 'ENOENT' });
  } finally { await blocked.cleanup(); }
  const escaped = await fixture({ sourceContents: { [relative]: 'const example = "-----BEGIN PRIVATE KEY-----\\nplaceholder\\n-----END PRIVATE KEY-----";' } });
  try { assert.equal((await runHandoverPublish(escaped.env, escaped)).uploadedCount, 4); }
  finally { await escaped.cleanup(); }
});

test('CLI emits a fixed failure code and aggregate fields without private environment details', () => {
  const secret = 'PRIVATE_CLI_TOKEN';
  const result = spawnSync(process.execPath, [new URL('../../../scripts/broadcast/handover-publish.mjs', import.meta.url).pathname], {
    encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: commit, BROADCAST_DRIVE_LIBRARY_OAUTH: secret },
  });
  assert.equal(result.status, 1);
  const report = JSON.parse(result.stderr);
  assert.deepEqual(Object.keys(report).sort(), ['allMd5Verified', 'allSizesVerified', 'error', 'existingIdsPreserved', 'sourceCommit', 'uploadedCount'].sort());
  assert.equal(report.error, 'handover_manual_main_gate_required');
  assert.equal(report.uploadedCount, 0);
  assert.equal((result.stdout + result.stderr).includes(secret), false);
});
