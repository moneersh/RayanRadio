import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import {
  GOOGLE_API_SCOPES, GOOGLE_OWNER, assertGoogleOwner, assertGoogleScopes,
  googleJson, requireGoogleCredentials, savePrivateGoogleEnv,
} from '../../../scripts/contact/authorize.mjs';

test('setup accepts only the verified station account', () => {
  assertGoogleOwner({ email: GOOGLE_OWNER, email_verified: true });
  assertGoogleOwner({ email: GOOGLE_OWNER.toUpperCase(), email_verified: true });
  for (const profile of [null, {}, { email: 'someone@gmail.com', email_verified: true },
    { email: GOOGLE_OWNER, email_verified: false }, { email: GOOGLE_OWNER, email_verified: 'true' }]) {
    assert.throws(() => assertGoogleOwner(profile), /Authorization refused/);
  }
});

test('setup requires both functional scopes and offline backend credentials', () => {
  assertGoogleScopes([...GOOGLE_API_SCOPES, 'openid', 'email'].join(' '));
  for (const scope of ['', ...GOOGLE_API_SCOPES]) assert.throws(() => assertGoogleScopes(scope), /Both Gmail/);
  const credentials = { GOOGLE_CLIENT_ID: 'fake-id', GOOGLE_CLIENT_SECRET: 'fake-secret' };
  requireGoogleCredentials(credentials);
  assert.throws(() => requireGoogleCredentials(credentials, true), /GOOGLE_REFRESH_TOKEN/);
  assert.throws(() => requireGoogleCredentials({ ...credentials, GOOGLE_CLIENT_SECRET: 'bad\nsecret' }));
});

test('credential output preserves values and replaces files with owner-only permissions', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'rayan-google-setup-'));
  try {
    const filename = path.join(directory, '.contact-google.env');
    const credentials = {
      GOOGLE_CLIENT_ID: 'fake-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'fake-"quoted"\\secret#hash',
      GOOGLE_REFRESH_TOKEN: 'fake-token/with+symbols=',
    };
    await savePrivateGoogleEnv(filename, credentials);
    assert.deepEqual(dotenv.parse(await readFile(filename)), credentials);
    assert.equal((await stat(filename)).mode & 0o777, 0o600);
    await chmod(filename, 0o644);
    await savePrivateGoogleEnv(filename, { ...credentials, GOOGLE_REFRESH_TOKEN: 'replacement' });
    assert.equal((await stat(filename)).mode & 0o777, 0o600);
    assert.equal(dotenv.parse(await readFile(filename)).GOOGLE_REFRESH_TOKEN, 'replacement');
    assert.deepEqual(await readdir(directory), ['.contact-google.env']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('malformed credential input never alters the stored file or general app environment', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'rayan-google-setup-'));
  try {
    const filename = path.join(directory, '.contact-google.env');
    await savePrivateGoogleEnv(filename, { GOOGLE_REFRESH_TOKEN: 'original' });
    for (const credentials of [
      { GOOGLE_REFRESH_TOKEN: 'bad\nNEW_VAR=malicious' },
      { GOOGLE_REFRESH_TOKEN: 'bad\rsecret' },
      { GOOGLE_REFRESH_TOKEN: 'bad\0secret' },
      { 'GOOGLE_REFRESH_TOKEN\nINJECTED': 'bad' },
      { GOOGLE_REFRESH_TOKEN: 42 },
    ]) await assert.rejects(savePrivateGoogleEnv(filename, credentials));
    assert.equal(dotenv.parse(await readFile(filename)).GOOGLE_REFRESH_TOKEN, 'original');
    for (const basename of ['.env', '.env.production', '.env.example']) {
      await assert.rejects(savePrivateGoogleEnv(path.join(directory, basename), { GOOGLE_REFRESH_TOKEN: 'bad' }), /does not overwrite/);
    }
    assert.deepEqual(await readdir(directory), ['.contact-google.env']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('Google failures do not reveal response bodies or network error credentials', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('secret-token-and-personal-info', { status: 403 });
    await assert.rejects(googleJson('https://example.invalid'), error => {
      assert.match(error.message, /HTTP 403/);
      assert.doesNotMatch(error.message, /secret-token|personal-info/);
      return true;
    });
    globalThis.fetch = async () => { throw new Error('secret-token-and-personal-info'); };
    await assert.rejects(googleJson('https://example.invalid'), /timed out or could not connect/);
  } finally { globalThis.fetch = originalFetch; }
});
