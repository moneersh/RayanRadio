#!/usr/bin/env node

import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';

export const GOOGLE_OWNER = 'rayanfm90.2@gmail.com';
export const GOOGLE_API_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/contacts',
];

export function loadContactGoogleEnv() {
  // Process environment wins, then private Google/runtime files, then general config.
  dotenv.config({ path: '.contact-google.env', quiet: true });
  dotenv.config({ path: '.env.contact.local', quiet: true });
  dotenv.config({ quiet: true });
}

export function requireGoogleCredentials(env = process.env, requireRefresh = false) {
  for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', ...(requireRefresh ? ['GOOGLE_REFRESH_TOKEN'] : [])]) {
    if (!env[key] || /[\r\n]/.test(env[key])) throw new Error(`Set ${key} in the backend environment before continuing.`);
  }
}

export async function googleJson(url, options = {}) {
  let response;
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new Error('Google request timed out or could not connect. Check connectivity and retry.');
  }
  if (!response.ok) {
    // Never print Google's response: it may contain personal information or tokens.
    throw new Error(`Google authorization/API request failed (HTTP ${response.status}). Check API enablement, credentials, and granted permissions.`);
  }
  try { return await response.json(); } catch { throw new Error('Google returned an invalid response.'); }
}

export function assertGoogleOwner(profile) {
  if (profile?.email_verified !== true || profile.email?.toLowerCase() !== GOOGLE_OWNER) {
    throw new Error(`Authorization refused: sign in with the verified account ${GOOGLE_OWNER}. No new credentials were saved.`);
  }
}

export function assertGoogleScopes(scope = '') {
  const granted = new Set(scope.split(/\s+/));
  if (GOOGLE_API_SCOPES.some(item => !granted.has(item))) {
    throw new Error('Both Gmail send and Google Contacts permissions are required. Reauthorize and grant both permissions.');
  }
}

export async function savePrivateGoogleEnv(output, values) {
  const filename = path.resolve(output);
  if (['.env', '.env.production', '.env.example'].includes(path.basename(filename))) {
    throw new Error('Use a dedicated private credential file; the setup tool does not overwrite application .env files.');
  }
  for (const [key, value] of Object.entries(values)) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(key) || typeof value !== 'string' || /[\r\n\0]/.test(value)) {
      throw new Error('Cannot save malformed credentials.');
    }
  }
  const content = '# Server-side Google credentials. Do not commit or serve this file.\n' +
    Object.entries(values).map(([key, value]) => `${key}='${value}'`).join('\n') + '\n';
  const parsed = dotenv.parse(content);
  if (Object.keys(parsed).length !== Object.keys(values).length ||
    Object.entries(values).some(([key, value]) => parsed[key] !== value)) {
    throw new Error('Cannot save credentials that cannot be represented safely in an environment file.');
  }
  const temporary = `${filename}.${randomBytes(12).toString('hex')}.tmp`;
  let file;
  try {
    file = await open(temporary, 'wx', 0o600);
    await file.writeFile(content);
    await file.sync();
    await file.close();
    file = undefined;
    await rename(temporary, filename);
  } finally {
    await file?.close();
    await unlink(temporary).catch(() => {});
  }
  return filename;
}

export async function authorizeGoogle({ env = process.env, output = '.contact-google.env' } = {}) {
  requireGoogleCredentials(env);
  const redirect = new URL(env.GOOGLE_REDIRECT_URI || 'http://localhost:3002/oauth/google/callback');
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname);
  if (redirect.username || redirect.password || redirect.search || redirect.hash ||
    (redirect.protocol !== 'https:' && !(redirect.protocol === 'http:' && loopback))) {
    throw new Error('GOOGLE_REDIRECT_URI must be HTTPS, or HTTP on localhost for owner-run setup, without query or fragment.');
  }
  const port = Number(env.GOOGLE_CALLBACK_PORT || (loopback && redirect.port ? redirect.port : 3002));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid GOOGLE_CALLBACK_PORT.');
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const authorization = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorization.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirect.href,
    response_type: 'code',
    scope: [...GOOGLE_API_SCOPES, 'openid', 'email'].join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    login_hint: GOOGLE_OWNER,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  }).toString();

  let finish;
  let fail;
  const completed = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  let processing = false;
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    let callback;
    try {
      if ((req.url || '').length > 4096) throw new Error();
      callback = new URL(req.url || '/', 'http://localhost');
    } catch { res.writeHead(400).end('Invalid callback request.'); return; }
    if (callback.pathname !== redirect.pathname || req.method !== 'GET') {
      res.writeHead(404).end('Not found.');
      return;
    }
    const supplied = Buffer.from(callback.searchParams.get('state') || '');
    const expected = Buffer.from(state);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      res.writeHead(403).end('Authorization state mismatch. Restart setup if this was your request.');
      return;
    }
    if (processing) { res.writeHead(409).end('Authorization is already processing.'); return; }
    processing = true;
    try {
      const code = callback.searchParams.get('code');
      if (callback.searchParams.has('error') || !code) throw new Error('Google authorization was declined. Restart setup to try again.');
      const tokens = await googleJson('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          code,
          code_verifier: verifier,
          grant_type: 'authorization_code',
          redirect_uri: redirect.href,
        }),
      });
      if (!tokens.access_token || !tokens.refresh_token) {
        throw new Error('Google did not return offline credentials. Reauthorize with consent; revoke the old app grant if necessary.');
      }
      assertGoogleScopes(tokens.scope);
      const profile = await googleJson('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      assertGoogleOwner(profile);
      const filename = await savePrivateGoogleEnv(output, {
        GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET,
        GOOGLE_REFRESH_TOKEN: tokens.refresh_token,
        GOOGLE_AUTHORIZED_EMAIL: GOOGLE_OWNER,
      });
      res.writeHead(200).end('Rayan FM account verified. Server credentials saved privately. You may close this window.');
      finish(filename);
    } catch (error) {
      res.writeHead(400).end('Authorization was not saved. See the setup terminal for the reason.');
      fail(error);
    }
  });
  const timeout = setTimeout(() => fail(new Error('Authorization timed out after ten minutes. Run setup again.')), 10 * 60_000);
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
    console.log(`Authorize only ${GOOGLE_OWNER} in your browser:\n${authorization.href}\n`);
    console.log(`Waiting for ${redirect.href}. The local callback listener is on 127.0.0.1:${port}.`);
    const filename = await completed;
    console.log(`Verified ${GOOGLE_OWNER}. Credentials saved with owner-only permissions to ${filename}.`);
    console.log('Add these values to the production secret store, restart the backend, then run the read-only Google check.');
    return filename;
  } finally {
    clearTimeout(timeout);
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('Usage: node scripts/contact-google-authorize.mjs [--output .contact-google.env]\nRequires backend GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Never pass secrets as CLI arguments.');
    return;
  }
  if (args.length && (args.length !== 2 || args[0] !== '--output')) throw new Error('Use --help for supported options.');
  loadContactGoogleEnv();
  await authorizeGoogle({ output: args[1] || '.contact-google.env' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
