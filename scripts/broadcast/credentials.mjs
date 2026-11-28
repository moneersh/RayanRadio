#!/usr/bin/env node
// Reads operator-supplied private files; never discovers keys or prints credential values.
import { spawn } from 'node:child_process';
import { createPrivateKey } from 'node:crypto';
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateRemoteConfig } from './sync.mjs';

export const BROADCAST_IDENTITY = 'rayan-fm-broadcast-reader@rayan-fm-contact.iam.gserviceaccount.com';
export const BROADCAST_REPOSITORY = 'moneersh/RayanRadio';
export const BROADCAST_SECRET = 'BROADCAST_RCLONE_CONFIG';
const templateUrl = new URL('../../deployment/broadcast/sync.example.json', import.meta.url);
const repositoryRoot = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const fail = code => { throw new Error(code); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const parse = value => { try { return JSON.parse(value); } catch { fail('invalid_private_json'); } };
const insideRepository = value => value === repositoryRoot || value.startsWith(repositoryRoot + path.sep);

async function privateInput(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) fail('absolute_private_file_required');
  const info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 1_048_576 || (info.mode & 0o077) !== 0
    || typeof process.getuid === 'function' && info.uid !== process.getuid()) fail('private_owned_file_required');
  if (insideRepository(await realpath(file))) fail('credentials_must_stay_outside_repository');
  return parse(await readFile(file, 'utf8'));
}

/** This identity needs Reader sharing on the approved folder, not project roles or delegation. */
export function validateServiceAccount(value) {
  if (!object(value) || value.type !== 'service_account' || value.project_id !== 'rayan-fm-contact'
    || value.client_email !== BROADCAST_IDENTITY || value.token_uri !== 'https://oauth2.googleapis.com/token'
    || value.universe_domain !== undefined && value.universe_domain !== 'googleapis.com'
    || typeof value.client_id !== 'string' || !/^\d{6,30}$/.test(value.client_id)
    || typeof value.private_key_id !== 'string' || !/^[a-f0-9]{10,128}$/i.test(value.private_key_id)
    || typeof value.private_key !== 'string' || !value.private_key.startsWith('-----BEGIN PRIVATE KEY-----')) fail('dedicated_broadcast_service_account_required');
  let key;
  try { key = createPrivateKey(value.private_key); } catch { fail('invalid_service_account_key'); }
  if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength || 0) < 2048) fail('invalid_service_account_key');
  // Drop unused metadata and any unrecognized authentication overrides.
  return Object.fromEntries(['type', 'project_id', 'private_key_id', 'private_key', 'client_email', 'client_id', 'token_uri', 'universe_domain']
    .filter(field => value[field] !== undefined).map(field => [field, value[field]]));
}

export function validateFtpCredentials(value) {
  if (!object(value) || Object.keys(value).some(field => !['username', 'password'].includes(field))
    || typeof value.username !== 'string' || !/^[A-Za-z0-9._@+-]{1,128}$/.test(value.username)
    || typeof value.password !== 'string' || !value.password || Buffer.byteLength(value.password) > 1024
    || /[\u0000-\u001f\u007f]/u.test(value.password)) fail('invalid_private_ftp_credentials');
  return value;
}

function childEnvironment() {
  return Object.fromEntries(['PATH', 'HOME', 'LANG', 'LC_ALL', 'GH_TOKEN', 'GITHUB_TOKEN']
    .filter(name => process.env[name]).map(name => [name, process.env[name]]));
}

/** Inputs travel through stdin. Child stdout/stderr are not forwarded to the terminal. */
export function runPrivateTool(binary, args, input, failureCode, { timeoutMs = 60_000, killGraceMs = 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['pipe', 'pipe', 'pipe'], env: childEnvironment() });
    const chunks = [];
    let bytes = 0, finished = false, stopping = false, forceTimer;
    const finish = (error, value) => {
      if (finished) return;
      finished = true; clearTimeout(timer); clearTimeout(forceTimer);
      if (error) reject(new Error(failureCode)); else resolve(value);
    };
    const stop = () => {
      if (finished || stopping) return;
      stopping = true;
      child.stdin.destroy();
      child.kill('SIGTERM');
      // Do not report failure while an ignored SIGTERM leaves the tool running.
      forceTimer = setTimeout(() => { if (!finished) child.kill('SIGKILL'); }, killGraceMs);
    };
    const timer = setTimeout(stop, timeoutMs);
    child.on('error', error => finish(error));
    child.stdin.on('error', () => {});
    child.stdout.on('data', chunk => {
      if (stopping) return;
      bytes += chunk.length;
      if (bytes > 16_384) stop();
      else chunks.push(chunk);
    });
    child.stderr.resume();
    child.on('exit', () => { if (stopping) { child.stdout.destroy(); child.stderr.destroy(); } });
    child.on('close', code => finish(code === 0 && !stopping ? null : new Error('tool_failed'), Buffer.concat(chunks).toString('utf8')));
    child.stdin.end(input);
  });
}

export async function buildCredentialConfig({ serviceAccount, ftp, rcloneBinary = 'rclone', run = runPrivateTool }) {
  const account = validateServiceAccount(serviceAccount);
  const login = validateFtpCredentials(ftp);
  const template = JSON.parse(await readFile(templateUrl, 'utf8'));
  let obscured;
  try { obscured = (await run(rcloneBinary, ['obscure', '-'], login.password + '\n', 'ftp_password_obscuring_failed')).trim(); }
  catch { fail('ftp_password_obscuring_failed'); }
  if (!/^[A-Za-z0-9_-]{20,4096}$/.test(obscured)) fail('invalid_obscured_password_response');
  const config = `[${template.sourceRemote}]\ntype = drive\nscope = drive.readonly\nroot_folder_id = ${template.approvedFolderId}\nservice_account_credentials = ${JSON.stringify(account)}\n\n[${template.destinationRemote}]\ntype = ftp\nhost = ${template.destinationHost}\nport = ${template.destinationPort}\nuser = ${login.username}\npass = ${obscured}\nexplicit_tls = true\ntls = false\nno_check_certificate = false\n`;
  validateRemoteConfig(config, template);
  return config;
}

async function savePrivateConfig(file, config) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) fail('absolute_private_output_required');
  const directory = path.dirname(file), info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077) !== 0
    || typeof process.getuid === 'function' && info.uid !== process.getuid()) fail('private_output_directory_required');
  if (insideRepository(path.join(await realpath(directory), path.basename(file)))) fail('credentials_must_stay_outside_repository');
  await writeFile(file, config, { mode: 0o600, flag: 'wx' });
}

export async function configureCredentials({ serviceAccountFile, ftpCredentialsFile, outputFile, publish = false, rcloneBinary = 'rclone', run = runPrivateTool }) {
  if (!outputFile && !publish) fail('private_output_or_publish_required');
  const [serviceAccount, ftp] = await Promise.all([privateInput(serviceAccountFile), privateInput(ftpCredentialsFile)]);
  const config = await buildCredentialConfig({ serviceAccount, ftp, rcloneBinary, run });
  if (outputFile) await savePrivateConfig(outputFile, config);
  if (publish) {
    try { await run('gh', ['secret', 'set', BROADCAST_SECRET, '--app', 'actions', '--repo', BROADCAST_REPOSITORY], config, 'github_secret_write_failed'); }
    catch { fail('github_secret_write_failed'); }
  }
  // This confirms configuration storage only, not connectivity, folder grants or an authenticated test.
  return { configured: true, serviceAccountEmail: BROADCAST_IDENTITY, ...(outputFile ? { outputFile } : {}), secretStored: publish, connectionTested: false, automaticCopyEnabled: false };
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help')) {
    console.log('Usage: node scripts/broadcast/credentials.mjs --service-account-json /private/key.json --ftp-credentials-json /private/ftp.json [--output /private/rclone.conf] [--publish] [--rclone /absolute/rclone]\nPrivate input files must be owned by you, mode 0600, and outside the repository. FTP JSON fields: username, password. --publish stores only the encrypted GitHub Actions secret; it never enables copying.');
    return;
  }
  const fields = new Map([['--service-account-json', 'serviceAccountFile'], ['--ftp-credentials-json', 'ftpCredentialsFile'], ['--output', 'outputFile'], ['--rclone', 'rcloneBinary']]);
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--publish' && options.publish === undefined) { options.publish = true; continue; }
    const field = fields.get(args[index]);
    if (!field || options[field] !== undefined || !args[index + 1] || args[index + 1].startsWith('--')) fail('invalid_cli_arguments');
    options[field] = args[++index];
  }
  console.log(JSON.stringify(await configureCredentials(options)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(JSON.stringify({ configured: false, error: /^[a-z0-9_]+$/.test(error.message) ? error.message : 'credential_setup_failed' })); process.exitCode = 1; });
}
