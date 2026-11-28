import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, writeFile, readFile, rm, chmod, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BROADCAST_IDENTITY, BROADCAST_REPOSITORY, BROADCAST_SECRET, validateServiceAccount, validateFtpCredentials, runPrivateTool, buildCredentialConfig, configureCredentials } from '../../../scripts/broadcast/credentials.mjs';

const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const serviceAccount = () => ({ type: 'service_account', project_id: 'rayan-fm-contact', private_key_id: '0123456789abcdef0123456789abcdef01234567', private_key: key, client_email: BROADCAST_IDENTITY, client_id: '123456789012345678901', token_uri: 'https://oauth2.googleapis.com/token', universe_domain: 'googleapis.com' });
const ftp = { username: 'ftp_test_only', password: 'PRIVATE_TEST_PASSWORD! =' };
const obscured = 'Obscured_TEST_Password_1234567890';

test('only the dedicated broadcast identity and canonical token endpoint can supply a service account', () => {
  assert.equal(validateServiceAccount(serviceAccount()).client_email, BROADCAST_IDENTITY);
  for (const changes of [{ client_email: 'rayan-fm-analytics-reader@rayan-fm-contact.iam.gserviceaccount.com' }, { project_id: 'another-project' }, { token_uri: 'https://attacker.invalid/token' }, { universe_domain: 'attacker.invalid' }, { private_key: 'not a key' }]) {
    assert.throws(() => validateServiceAccount({ ...serviceAccount(), ...changes }));
  }
  const value = validateServiceAccount({ ...serviceAccount(), auth_uri: 'https://unused.invalid', custom_override: 'discard me' });
  assert.equal(Object.hasOwn(value, 'custom_override'), false);
  assert.equal(Object.hasOwn(value, 'auth_uri'), false);
});

test('FTP values cannot inject config lines or be silently truncated by stdin password obscuring', () => {
  assert.equal(validateFtpCredentials(ftp), ftp);
  for (const value of [{ ...ftp, username: 'ftp_test\npass=bad' }, { ...ftp, password: 'first\nsecond' }, { ...ftp, password: '' }, { ...ftp, password: '\u0000bad' }, { ...ftp, host: 'attacker.invalid' }]) assert.throws(() => validateFtpCredentials(value));
});

test('generated config embeds read-only scoped service account JSON and sends FTP plaintext only through stdin', async () => {
  const calls = [];
  const config = await buildCredentialConfig({ serviceAccount: serviceAccount(), ftp, rcloneBinary: '/usr/local/bin/rclone', run: async (...args) => { calls.push(args); return obscured + '\n'; } });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 2), ['/usr/local/bin/rclone', ['obscure', '-']]);
  assert.equal(calls[0][2], ftp.password + '\n');
  assert.equal(JSON.stringify(calls[0][1]).includes(ftp.password), false);
  assert.equal(config.includes(ftp.password), false);
  assert.match(config, /scope = drive\.readonly\nroot_folder_id = 1TsgzZ03eOBgsbxg1lh7rSvIP-Phgea5l\n/);
  const inline = config.split('\n').find(line => line.startsWith('service_account_credentials = '));
  assert.equal(JSON.parse(inline.slice('service_account_credentials = '.length)).private_key, key);
  assert.equal(config.includes('service_account_file ='), false);
  assert.match(config, /host = broadcast\.shoutstream\.co\.uk\nport = 2121\n/);
  assert.match(config, /explicit_tls = true\ntls = false\nno_check_certificate = false\n/);
});

async function setup() {
  const directory = await mkdtemp(path.join(tmpdir(), 'rayan-broadcast-credentials-test-'));
  const serviceAccountFile = path.join(directory, 'service-account.json'), ftpCredentialsFile = path.join(directory, 'ftp.json');
  await writeFile(serviceAccountFile, JSON.stringify(serviceAccount()), { mode: 0o600 });
  await writeFile(ftpCredentialsFile, JSON.stringify(ftp), { mode: 0o600 });
  const calls = [];
  const run = async (...args) => { calls.push(args); return args[0] === 'gh' ? 'success' : obscured + '\n'; };
  return { directory, serviceAccountFile, ftpCredentialsFile, calls, run, close: () => rm(directory, { recursive: true, force: true }) };
}

test('private config output and GitHub storage never place credential values in command arguments or returned metadata', async () => {
  const context = await setup();
  try {
    const outputFile = path.join(context.directory, 'rclone.conf');
    const result = await configureCredentials({ ...context, outputFile, publish: true });
    assert.equal((await stat(outputFile)).mode & 0o777, 0o600);
    const secret = context.calls.find(call => call[0] === 'gh');
    assert.deepEqual(secret[1], ['secret', 'set', BROADCAST_SECRET, '--app', 'actions', '--repo', BROADCAST_REPOSITORY]);
    assert.equal(secret[2], await readFile(outputFile, 'utf8'));
    assert.equal(secret[2].includes('service_account_credentials ='), true);
    assert.equal(JSON.stringify(secret[1]).includes('PRIVATE_'), false);
    assert.equal(JSON.stringify(result).includes('PRIVATE_'), false);
    assert.equal(JSON.stringify(result).includes('BEGIN PRIVATE KEY'), false);
    assert.equal(result.secretStored, true);
    assert.equal(result.connectionTested, false);
    assert.equal(result.automaticCopyEnabled, false);
    assert.equal(context.calls.some(call => call[0] === 'gh' && call[1][0] !== 'secret'), false);
  } finally { await context.close(); }
});

test('permissive or symlinked private inputs and existing output files fail before GitHub is contacted', async () => {
  const context = await setup();
  try {
    const outputFile = path.join(context.directory, 'rclone.conf');
    await chmod(context.ftpCredentialsFile, 0o644);
    await assert.rejects(() => configureCredentials({ ...context, outputFile, publish: true }), /private_owned_file_required/);
    assert.equal(context.calls.length, 0);
    await chmod(context.ftpCredentialsFile, 0o600);
    const link = path.join(context.directory, 'linked.json'); await symlink(context.ftpCredentialsFile, link);
    await assert.rejects(() => configureCredentials({ ...context, ftpCredentialsFile: link, outputFile, publish: true }), /private_owned_file_required/);
    await writeFile(outputFile, 'existing private config', { mode: 0o600 });
    await assert.rejects(() => configureCredentials({ ...context, outputFile, publish: true }));
    assert.equal(await readFile(outputFile, 'utf8'), 'existing private config');
    assert.equal(context.calls.some(call => call[0] === 'gh'), false);
  } finally { await context.close(); }
});

test('provider failures cannot leak stderr or claim stored credentials or active copying', async () => {
  const context = await setup();
  try {
    const run = async (binary, args) => { if (binary === 'gh') throw new Error('Provider leaked PRIVATE_TEST_PASSWORD'); return obscured; };
    await assert.rejects(() => configureCredentials({ ...context, outputFile: undefined, publish: true, run }), { message: 'github_secret_write_failed' });
    await assert.rejects(() => buildCredentialConfig({ serviceAccount: serviceAccount(), ftp, run: async () => { throw new Error('Provider leaked PRIVATE_TEST_PASSWORD'); } }), { message: 'ftp_password_obscuring_failed' });
    await assert.rejects(() => buildCredentialConfig({ serviceAccount: serviceAccount(), ftp, run: async () => 'invalid response\nPRIVATE_TEST_PASSWORD' }), /invalid_obscured_password_response/);
  } finally { await context.close(); }
});

test('a timed-out credential tool that ignores SIGTERM is killed before failure is returned', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'rayan-credential-process-test-'));
  const pidFile = path.join(directory, 'child.pid');
  let pid;
  try {
    const childCode = "process.on('SIGTERM',()=>{});require('node:fs').writeFileSync(process.argv[1],String(process.pid));setInterval(()=>{},1000);";
    await assert.rejects(() => runPrivateTool(process.execPath, ['-e', childCode, pidFile], 'PRIVATE_TEST_STDIN', 'credential_tool_timeout', { timeoutMs: 500, killGraceMs: 50 }), { message: 'credential_tool_timeout' });
    pid = Number(await readFile(pidFile, 'utf8'));
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  } finally {
    if (pid) { try { process.kill(pid, 'SIGKILL'); } catch {} }
    await rm(directory, { recursive: true, force: true });
  }
});
