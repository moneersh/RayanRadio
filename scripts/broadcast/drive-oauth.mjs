#!/usr/bin/env node
// A local operator explicitly authorizes this connection in their normal browser.
// Tokens and client secrets are never printed or passed in process arguments.
import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BROADCAST_REPOSITORY, runPrivateTool } from './credentials.mjs';

export const LIBRARY_OAUTH_SECRET = 'BROADCAST_DRIVE_LIBRARY_OAUTH';
export const LIBRARY_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
export const STATION_EMAIL = 'rayanfm90.2@gmail.com';
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const repositoryRoot = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const fail = code => { throw new Error(code); };
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const textSecret = (value, max = 16_384) => typeof value === 'string' && value.length > 0 && value.length <= max && /^[\x21-\x7e]+$/.test(value);
const validClientId = value => typeof value === 'string' && /^[0-9]{6,30}-[A-Za-z0-9_-]{10,200}\.apps\.googleusercontent\.com$/.test(value);
const validClientSecret = value => textSecret(value, 512) && /^[A-Za-z0-9_-]{8,512}$/.test(value);

export function validateDesktopClient(value) {
  const installed = value?.installed;
  if (!record(value) || !record(installed) || value.web !== undefined
    || installed.project_id !== 'rayan-fm-contact' || !validClientId(installed.client_id)
    || !validClientSecret(installed.client_secret)
    || installed.auth_uri !== 'https://accounts.google.com/o/oauth2/auth'
    && installed.auth_uri !== AUTH_ENDPOINT
    || installed.token_uri !== TOKEN_ENDPOINT
    || !Array.isArray(installed.redirect_uris) || installed.redirect_uris.length === 0
    || installed.redirect_uris.some(uri => !['http://localhost', 'http://127.0.0.1'].includes(uri))) fail('dedicated_desktop_oauth_client_required');
  return { client_id: installed.client_id, client_secret: installed.client_secret };
}

/** Retain only the fields used by Rclone; reject line breaks and auth overrides. */
export function validateLibraryOAuthCredentials(value) {
  if (!record(value) || !validClientId(value.client_id) || !validClientSecret(value.client_secret)
    || !record(value.token) || !textSecret(value.token.access_token) || !textSecret(value.token.refresh_token)
    || value.token.token_type !== 'Bearer' || typeof value.token.expiry !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(value.token.expiry)
    || !Number.isFinite(Date.parse(value.token.expiry))) fail('invalid_library_oauth_credentials');
  return {
    client_id: value.client_id,
    client_secret: value.client_secret,
    token: {
      access_token: value.token.access_token,
      token_type: 'Bearer',
      refresh_token: value.token.refresh_token,
      expiry: value.token.expiry,
    },
  };
}

export function buildLibraryRemoteConfig(credentials, folderId, remoteName = 'rayan-library') {
  const value = validateLibraryOAuthCredentials(credentials);
  if (typeof folderId !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(folderId)
    || typeof remoteName !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(remoteName)) fail('invalid_library_drive_remote');
  return `[${remoteName}]\ntype = drive\nscope = drive\nroot_folder_id = ${folderId}\nclient_id = ${value.client_id}\nclient_secret = ${value.client_secret}\ntoken = ${JSON.stringify(value.token)}\n`;
}

export async function readDesktopClient(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) fail('absolute_private_file_required');
  const info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 1_048_576 || (info.mode & 0o077) !== 0
    || typeof process.getuid === 'function' && info.uid !== process.getuid()) fail('private_owned_file_required');
  const actual = await realpath(file);
  if (actual === repositoryRoot || actual.startsWith(repositoryRoot + path.sep)) fail('credentials_must_stay_outside_repository');
  let value;
  try { value = JSON.parse(await readFile(file, 'utf8')); } catch { fail('invalid_private_client_json'); }
  return validateDesktopClient(value);
}

const sameState = (received, expected) => {
  if (typeof received !== 'string' || Buffer.byteLength(received) !== Buffer.byteLength(expected)) return false;
  return timingSafeEqual(Buffer.from(received), Buffer.from(expected));
};

/** Start a bounded, loopback-only flow. The caller chooses when to open its URL. */
export async function beginLibraryAuthorization(client, { timeoutMs = 600_000 } = {}) {
  if (!record(client) || !validClientId(client.client_id) || !validClientSecret(client.client_secret)) fail('dedicated_desktop_oauth_client_required');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600_000) fail('invalid_oauth_timeout');
  const verifier = randomBytes(48).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  let resolveCode, rejectCode, timer, settled = false;
  const result = new Promise((resolve, reject) => { resolveCode = resolve; rejectCode = reject; });
  // Register a rejection handler immediately, including while the operator opens the URL.
  result.catch(() => {});
  const reply = (response, status, message) => {
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", 'X-Content-Type-Options': 'nosniff' });
    response.end(message);
  };
  const settle = (error, code) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    server.close();
    if (error) rejectCode(new Error(error)); else resolveCode(code);
  };
  let redirectUri;
  const server = createServer((request, response) => {
    try {
      if (!redirectUri || request.method !== 'GET' || request.headers.host !== new URL(redirectUri).host
        || typeof request.url !== 'string' || request.url.length > 8192) { reply(response, 400, 'Invalid authorization response.'); return; }
      const callback = new URL(request.url, redirectUri);
      if (callback.origin !== new URL(redirectUri).origin || callback.pathname !== '/oauth2/callback'
        || callback.username || callback.password || callback.hash
        || [...callback.searchParams.keys()].some(name => !['code', 'state', 'scope', 'authuser', 'prompt', 'iss', 'error', 'error_description', 'error_uri'].includes(name))
        || ['code', 'state', 'error', 'iss'].some(name => callback.searchParams.getAll(name).length > 1)
        || callback.searchParams.has('iss') && callback.searchParams.get('iss') !== 'https://accounts.google.com'
        || !sameState(callback.searchParams.get('state'), state)) { reply(response, 400, 'Invalid authorization response.'); return; }
      if (settled) { reply(response, 409, 'Authorization was already received.'); return; }
      if (callback.searchParams.has('error')) {
        reply(response, 400, 'Google authorization was declined. Return to the operator terminal.');
        settle('oauth_authorization_denied'); return;
      }
      const code = callback.searchParams.get('code');
      if (!textSecret(code, 4096)) { reply(response, 400, 'Invalid authorization response.'); return; }
      reply(response, 200, 'Authorization received. You may close this tab. Check the operator terminal for connection setup status.');
      settle(null, code);
    } catch { reply(response, 400, 'Invalid authorization response.'); }
  });
  server.requestTimeout = 10_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 1000;
  await new Promise((resolve, reject) => {
    server.once('error', () => reject(new Error('oauth_loopback_server_failed')));
    server.listen(0, '127.0.0.1', resolve);
  });
  redirectUri = `http://127.0.0.1:${server.address().port}/oauth2/callback`;
  timer = setTimeout(() => settle('oauth_authorization_timed_out'), timeoutMs);
  const auth = new URL(AUTH_ENDPOINT);
  auth.search = new URLSearchParams({ client_id: client.client_id, redirect_uri: redirectUri, response_type: 'code', scope: LIBRARY_DRIVE_SCOPE, access_type: 'offline', prompt: 'consent', login_hint: STATION_EMAIL, state, code_challenge: challenge, code_challenge_method: 'S256' });
  return {
    authorizationUrl: auth.href,
    redirectUri,
    result,
    close: () => settle('oauth_authorization_cancelled'),
    exchange: async ({ fetchImpl = fetch, now = Date.now } = {}) => {
      const code = await result;
      return exchangeLibraryCode(client, { code, verifier, redirectUri, fetchImpl, now });
    },
  };
}

async function safeJson(response) {
  if (!response?.ok) fail('oauth_provider_request_failed');
  const raw = await response.text();
  if (raw.length > 65_536) fail('oauth_provider_response_invalid');
  try { return JSON.parse(raw); } catch { fail('oauth_provider_response_invalid'); }
}

async function exchangeLibraryCode(client, { code, verifier, redirectUri, fetchImpl, now }) {
  let response;
  try {
    response = await fetchImpl(TOKEN_ENDPOINT, {
      method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: client.client_id, client_secret: client.client_secret, code, code_verifier: verifier, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
      signal: AbortSignal.timeout(30_000),
    });
    const token = await safeJson(response);
    if (typeof token.scope !== 'string' || !token.scope.split(' ').includes(LIBRARY_DRIVE_SCOPE)
      || !Number.isInteger(token.expires_in) || token.expires_in < 1 || token.expires_in > 86_400) fail('required_drive_scope_not_granted');
    const credentials = validateLibraryOAuthCredentials({ ...client, token: { access_token: token.access_token, token_type: token.token_type, refresh_token: token.refresh_token, expiry: new Date(now() + token.expires_in * 1000).toISOString() } });
    const profile = await safeJson(await fetchImpl('https://www.googleapis.com/drive/v3/about?fields=user%28emailAddress%29', {
      method: 'GET', redirect: 'error', headers: { Authorization: `Bearer ${credentials.token.access_token}` }, signal: AbortSignal.timeout(30_000),
    }));
    if (profile?.user?.emailAddress?.toLowerCase() !== STATION_EMAIL) fail('station_drive_account_required');
    return credentials;
  } catch (error) {
    if (['required_drive_scope_not_granted', 'invalid_library_oauth_credentials', 'station_drive_account_required', 'oauth_provider_request_failed', 'oauth_provider_response_invalid'].includes(error?.message)) throw error;
    fail('oauth_token_exchange_failed');
  }
}

export async function configureLibraryOAuth({ clientFile, publish, onAuthorizationUrl, fetchImpl = fetch, run = runPrivateTool, timeoutMs = 600_000, now = Date.now }) {
  if (publish !== true || typeof onAuthorizationUrl !== 'function') fail('private_publish_and_browser_authorization_required');
  const client = await readDesktopClient(clientFile);
  const flow = await beginLibraryAuthorization(client, { timeoutMs });
  try {
    await onAuthorizationUrl(flow.authorizationUrl);
    const credentials = await flow.exchange({ fetchImpl, now });
    try { await run('gh', ['secret', 'set', LIBRARY_OAUTH_SECRET, '--app', 'actions', '--repo', BROADCAST_REPOSITORY], JSON.stringify(credentials), 'github_library_secret_write_failed'); }
    catch { fail('github_library_secret_write_failed'); }
    return { configured: true, stationAccount: STATION_EMAIL, storedSecret: LIBRARY_OAUTH_SECRET, uploadedFiles: 0, automaticCopyEnabled: false };
  } finally { flow.close(); }
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help')) {
    console.log('Usage: node scripts/broadcast/drive-oauth.mjs --client-json /private/desktop-client.json --publish\nUses normal-browser station consent, loopback PKCE and encrypted GitHub Actions storage. The client JSON must be outside the repository and mode 0600. Full Drive access must be explicitly approved before consent. No browser is opened automatically.');
    return;
  }
  if (args.length !== 3 || args[0] !== '--client-json' || !args[1] || args[2] !== '--publish') fail('invalid_cli_arguments');
  const result = await configureLibraryOAuth({ clientFile: args[1], publish: true, onAuthorizationUrl: authorizationUrl => console.log(JSON.stringify({ authorizationUrl, expiresInSeconds: 600, scope: LIBRARY_DRIVE_SCOPE })) });
  console.log(JSON.stringify(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(JSON.stringify({ configured: false, error: /^[a-z0-9_]+$/.test(error?.message) ? error.message : 'library_oauth_setup_failed' })); process.exitCode = 1; });
}
