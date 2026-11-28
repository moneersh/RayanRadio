import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, chmod, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  LIBRARY_DRIVE_SCOPE, LIBRARY_OAUTH_SECRET, STATION_EMAIL,
  validateDesktopClient, validateLibraryOAuthCredentials, buildLibraryRemoteConfig,
  beginLibraryAuthorization, configureLibraryOAuth, readDesktopClient,
} from '../../../scripts/broadcast/drive-oauth.mjs';

const client = { client_id: '123456789012-abcdefghijklmnopqrstuvwxyz.apps.googleusercontent.com', client_secret: 'GOCSPX_PRIVATE_TEST_CLIENT_SECRET' };
const clientFileValue = { installed: { ...client, project_id: 'rayan-fm-contact', auth_uri: 'https://accounts.google.com/o/oauth2/auth', token_uri: 'https://oauth2.googleapis.com/token', redirect_uris: ['http://localhost'] } };
const credentials = overrides => ({ ...client, token: { access_token: 'PRIVATE_TEST_ACCESS_TOKEN', token_type: 'Bearer', refresh_token: 'PRIVATE_TEST_REFRESH_TOKEN', expiry: '2026-11-28T06:00:00.000Z' }, ...overrides });
const response = value => new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });
const tokenResponse = overrides => response({ access_token: 'PRIVATE_TEST_ACCESS_TOKEN', token_type: 'Bearer', refresh_token: 'PRIVATE_TEST_REFRESH_TOKEN', expires_in: 3600, scope: LIBRARY_DRIVE_SCOPE, ...overrides });

function callbackUrl(flow, extra = {}) {
  const url = new URL(flow.redirectUri);
  url.search = new URLSearchParams({ code: 'PRIVATE_AUTHORIZATION_CODE', state: new URL(flow.authorizationUrl).searchParams.get('state'), ...extra });
  return url;
}

test('desktop client metadata rejects web clients, alternate endpoints, userinfo and wrong projects', () => {
  assert.deepEqual(validateDesktopClient(clientFileValue), client);
  for (const value of [
    { web: clientFileValue.installed },
    { ...clientFileValue, web: {} },
    { installed: { ...clientFileValue.installed, project_id: 'unrelated-project' } },
    { installed: { ...clientFileValue.installed, token_uri: 'https://oauth2.googleapis.com@attacker.invalid/token' } },
    { installed: { ...clientFileValue.installed, auth_uri: 'https://accounts.google.com.evil.invalid/auth' } },
    { installed: { ...clientFileValue.installed, redirect_uris: ['https://attacker.invalid'] } },
    { installed: { ...clientFileValue.installed, client_secret: 'secret\n[evil]' } },
  ]) assert.throws(() => validateDesktopClient(value), /dedicated_desktop_oauth_client_required/);
});

test('cloud OAuth remote is folder-scoped and cannot contain injected INI fields or authentication overrides', () => {
  const input = { ...credentials(), token_uri: 'https://attacker.invalid', token: { ...credentials().token, provider_override: 'PRIVATE_OTHER' } };
  const validated = validateLibraryOAuthCredentials(input);
  assert.equal(validated.token_uri, undefined);
  assert.equal(validated.token.provider_override, undefined);
  const config = buildLibraryRemoteConfig(input, 'abcdefghijk123456');
  assert.match(config, /^\[rayan-library\]\ntype = drive\nscope = drive\nroot_folder_id = abcdefghijk123456\n/);
  assert.equal(config.includes('attacker'), false);
  for (const value of [null, credentials({ client_id: 'bad\nclient' }), credentials({ token: { ...credentials().token, refresh_token: '' } }), credentials({ token: { ...credentials().token, access_token: 'bad\nvalue' } }), credentials({ token: { ...credentials().token, token_type: 'Basic' } }), credentials({ token: { ...credentials().token, expiry: 'invalid' } })]) assert.throws(() => validateLibraryOAuthCredentials(value), /invalid_library_oauth_credentials/);
  assert.throws(() => buildLibraryRemoteConfig(credentials(), 'abc\n[unsafe]'), /invalid_library_drive_remote/);
  assert.throws(() => buildLibraryRemoteConfig(credentials(), 'abcdefghijk123456', 'unsafe\nremote'), /invalid_library_drive_remote/);
});

test('loopback browser flow uses independent state, S256 PKCE, offline consent and no client secret in the authorization URL', async () => {
  const flow = await beginLibraryAuthorization(client);
  const requests = [];
  try {
    const auth = new URL(flow.authorizationUrl);
    assert.equal(auth.origin + auth.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(auth.searchParams.get('scope'), LIBRARY_DRIVE_SCOPE);
    assert.equal(auth.searchParams.get('login_hint'), STATION_EMAIL);
    assert.equal(auth.searchParams.get('access_type'), 'offline');
    assert.equal(auth.searchParams.get('prompt'), 'consent');
    assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(auth.searchParams.get('state').length, 43);
    assert.equal(flow.authorizationUrl.includes(client.client_secret), false);
    assert.equal(auth.searchParams.has('code_verifier'), false);
    assert.match(flow.redirectUri, /^http:\/\/127\.0\.0\.1:\d+\/oauth2\/callback$/);
    assert.equal((await fetch(callbackUrl(flow))).status, 200);
    const result = await flow.exchange({ now: () => Date.parse('2026-11-28T05:00:00Z'), fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return url === 'https://oauth2.googleapis.com/token' ? tokenResponse() : response({ user: { emailAddress: STATION_EMAIL } });
    } });
    assert.deepEqual(result, credentials());
    const body = requests[0].options.body;
    assert.equal(body.get('code'), 'PRIVATE_AUTHORIZATION_CODE');
    assert.equal(body.get('client_secret'), client.client_secret);
    assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), auth.searchParams.get('code_challenge'));
    assert.equal(body.get('redirect_uri'), flow.redirectUri);
    assert.equal(requests[1].url, 'https://www.googleapis.com/drive/v3/about?fields=user%28emailAddress%29');
    assert.equal(requests[1].options.headers.Authorization, 'Bearer PRIVATE_TEST_ACCESS_TOKEN');
  } finally { flow.close(); }
});

test('wrong or duplicate state and unrelated callbacks cannot consume the legitimate browser response', async () => {
  const flow = await beginLibraryAuthorization(client);
  try {
    assert.equal((await fetch(callbackUrl(flow, { state: 'wrong' }))).status, 400);
    const duplicate = callbackUrl(flow); duplicate.searchParams.append('state', new URL(flow.authorizationUrl).searchParams.get('state'));
    assert.equal((await fetch(duplicate)).status, 400);
    const wrongPath = callbackUrl(flow); wrongPath.pathname = '/other';
    assert.equal((await fetch(wrongPath)).status, 400);
    assert.equal((await fetch(callbackUrl(flow), { method: 'POST' })).status, 400);
    assert.equal((await fetch(callbackUrl(flow))).status, 200);
    assert.equal(await flow.result, 'PRIVATE_AUTHORIZATION_CODE');
  } finally { flow.close(); }
});

test('Google issuer metadata is accepted only once and only for the exact expected issuer', async () => {
  const flow = await beginLibraryAuthorization(client);
  try {
    assert.equal((await fetch(callbackUrl(flow, { iss: 'https://accounts.google.com.evil.invalid' }))).status, 400);
    assert.equal((await fetch(callbackUrl(flow, { iss: 'https://accounts.google.com/' }))).status, 400);
    const duplicate = callbackUrl(flow, { iss: 'https://accounts.google.com' });
    duplicate.searchParams.append('iss', 'https://accounts.google.com');
    assert.equal((await fetch(duplicate)).status, 400);
    assert.equal((await fetch(callbackUrl(flow, { iss: 'https://accounts.google.com' }))).status, 200);
    assert.equal(await flow.result, 'PRIVATE_AUTHORIZATION_CODE');
  } finally { flow.close(); }
});

test('explicit refusal and bounded timeout reject without reflecting provider content', async () => {
  const denied = await beginLibraryAuthorization(client);
  try {
    const callback = callbackUrl(denied, { error: 'PRIVATE_PROVIDER_ERROR', error_description: 'PRIVATE_PROVIDER_DETAILS' });
    const deniedResponse = await fetch(callback);
    assert.equal(deniedResponse.status, 400);
    assert.equal((await deniedResponse.text()).includes('PRIVATE_'), false);
    await assert.rejects(denied.result, { message: 'oauth_authorization_denied' });
  } finally { denied.close(); }
  const timed = await beginLibraryAuthorization(client, { timeoutMs: 10 });
  await assert.rejects(timed.result, { message: 'oauth_authorization_timed_out' });
  timed.close();
});

test('token exchange requires full Drive scope, offline refresh and the station account before credentials are accepted', async () => {
  for (const [makeToken, profile, expected] of [
    [() => tokenResponse({ scope: 'https://www.googleapis.com/auth/drive.readonly' }), STATION_EMAIL, 'required_drive_scope_not_granted'],
    [() => tokenResponse({ refresh_token: '' }), STATION_EMAIL, 'invalid_library_oauth_credentials'],
    [() => tokenResponse(), 'other@example.com', 'station_drive_account_required'],
    [() => new Response('PRIVATE_PROVIDER_ERROR', { status: 400 }), STATION_EMAIL, 'oauth_provider_request_failed'],
  ]) {
    const flow = await beginLibraryAuthorization(client);
    try {
      await fetch(callbackUrl(flow));
      await assert.rejects(flow.exchange({ fetchImpl: async url => url === 'https://oauth2.googleapis.com/token' ? makeToken() : response({ user: { emailAddress: profile } }) }), { message: expected });
    } finally { flow.close(); }
  }
});

test('private client file permissions and paths are checked before any browser or token exchange', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-oauth-client-test-'));
  try {
    const file = path.join(folder, 'client.json');
    await writeFile(file, JSON.stringify(clientFileValue), { mode: 0o600 });
    assert.deepEqual(await readDesktopClient(file), client);
    await chmod(file, 0o644);
    await assert.rejects(readDesktopClient(file), /private_owned_file_required/);
    await chmod(file, 0o600);
    const link = path.join(folder, 'link.json'); await symlink(file, link);
    await assert.rejects(readDesktopClient(link), /private_owned_file_required/);
    await assert.rejects(readDesktopClient('relative.json'), /absolute_private_file_required/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('configured OAuth is stored through GitHub stdin only after browser authorization and station verification', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'rayan-oauth-publish-test-'));
  const calls = [];
  try {
    const file = path.join(folder, 'client.json');
    await writeFile(file, JSON.stringify(clientFileValue), { mode: 0o600 });
    const result = await configureLibraryOAuth({
      clientFile: file, publish: true, now: () => Date.parse('2026-11-28T05:00:00Z'),
      onAuthorizationUrl: async authorizationUrl => {
        const auth = new URL(authorizationUrl);
        const callback = new URL(auth.searchParams.get('redirect_uri'));
        callback.search = new URLSearchParams({ code: 'PRIVATE_AUTHORIZATION_CODE', state: auth.searchParams.get('state') });
        await fetch(callback);
      },
      fetchImpl: async url => url === 'https://oauth2.googleapis.com/token' ? tokenResponse() : response({ user: { emailAddress: STATION_EMAIL } }),
      run: async (...args) => { calls.push(args); return ''; },
    });
    assert.deepEqual(calls[0].slice(0, 2), ['gh', ['secret', 'set', LIBRARY_OAUTH_SECRET, '--app', 'actions', '--repo', 'moneersh/RayanRadio']]);
    assert.deepEqual(JSON.parse(calls[0][2]), credentials());
    assert.equal(JSON.stringify(calls[0][1]).includes('PRIVATE_'), false);
    assert.equal(JSON.stringify(result).includes('PRIVATE_'), false);
    assert.equal(result.configured, true);
    assert.equal(result.automaticCopyEnabled, false);
    await assert.rejects(configureLibraryOAuth({ clientFile: file, publish: false }), /private_publish_and_browser_authorization_required/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
