#!/usr/bin/env node
import { isIP } from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveContactApi } from '../../src/features/contact/services/contactApi.ts';

const frontendOrigins = ['https://rayanfm.net', 'https://www.rayanfm.net'];
const settingHelp = 'Set VITE_CONTACT_API_BASE_URL to the deployed backend’s public HTTPS origin, or use the Pages workflow contact_api_base_url input, then rerun this check.';

function publicOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const endpoints = resolveContactApi(value, false);
  if (!endpoints) return null;
  const url = new URL(endpoints.contact);
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' || host === 'localhost' || !host.includes('.') && !isIP(host)
    || /\.(?:localhost|local|internal)$/.test(host)) return null;
  if (isIP(host) === 4) {
    const [a, b, c] = host.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254
      || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168
      || a === 100 && b >= 64 && b <= 127 || a === 198 && (b === 18 || b === 19)
      || a === 192 && b === 0 && (c === 0 || c === 2)
      || a === 198 && b === 51 && c === 100 || a === 203 && b === 0 && c === 113) return null;
  }
  if (isIP(host) === 6 && (host === '::' || host === '::1' || /^(?:f[cd]|fe[89ab]|ff|::ffff:|2001:db8:)/.test(host))) return null;
  return url.origin;
}

/** Read-only readiness checks. Never submits an inquiry or invokes Google APIs. */
export async function verifyContactDeployment(base, { fetchImpl = globalThis.fetch, origins = frontendOrigins, timeoutMs = 10000 } = {}) {
  const origin = publicOrigin(base);
  if (!origin) throw new Error(`A nonempty public HTTPS backend origin is required. ${settingHelp}`);
  if (!Array.isArray(origins) || !origins.length || origins.some(value => publicOrigin(value) !== value)) throw new Error('Frontend origins must be exact public HTTPS origins.');
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60000) throw new Error('timeoutMs must be between 1 and 60000.');
  const endpoints = resolveContactApi(origin, false);

  async function request(url, method, headers = {}) {
    let response;
    try {
      response = await fetchImpl(url, { method, headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new Error(`${method} ${new URL(url).pathname} could not be reached. Check backend deployment and HTTPS.`);
    }
    if (!response.ok) throw new Error(`${method} ${new URL(url).pathname} returned HTTP ${response.status}. A deployed contact backend must serve this route.`);
    return response;
  }
  async function json(response, label) {
    if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new Error(`${label} must return JSON, not a static page or SPA fallback.`);
    try { return await response.json(); } catch { throw new Error(`${label} returned invalid JSON.`); }
  }
  function checkCors(response, expected, label) {
    if (response.headers.get('access-control-allow-origin') !== expected) throw new Error(`${label} must allow the exact frontend origin ${expected}.`);
  }

  const health = await json(await request(`${origin}/api/health`, 'GET', { Accept: 'application/json' }), 'Health check');
  if (health?.status !== 'ok') throw new Error('Health check did not report status ok.');
  for (const frontend of origins) {
    const challenge = await request(endpoints.challenge, 'GET', { Accept: 'application/json', Origin: frontend });
    checkCors(challenge, frontend, 'Challenge response');
    const payload = await json(challenge, 'Challenge response');
    if (typeof payload?.token !== 'string' || !payload.token.trim()) throw new Error('Challenge response did not contain a token.');
    const preflight = await request(endpoints.contact, 'OPTIONS', {
      Origin: frontend, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type',
    });
    if (preflight.status !== 204) throw new Error('Contact preflight must return HTTP 204.');
    checkCors(preflight, frontend, 'Contact preflight');
    const values = name => new Set((preflight.headers.get(name) || '').split(',').map(value => value.trim().toLowerCase()));
    if (!values('access-control-allow-methods').has('post') || !values('access-control-allow-headers').has('content-type')) throw new Error('Contact preflight must allow POST and the Content-Type header.');
  }
  return { origin, origins: [...origins], checks: 1 + 2 * origins.length };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') {
    console.log('Usage: npm run contact:deployment:check -- [https://backend.example.com]\nDefaults to VITE_CONTACT_API_BASE_URL. Performs GET and OPTIONS checks only; no inquiries or emails are sent.');
    return;
  }
  if (args.length > 1) throw new Error('Supply one backend origin, or use --help.');
  const result = await verifyContactDeployment(args[0] || process.env.VITE_CONTACT_API_BASE_URL);
  console.log(`Contact backend ready: ${result.origin}; ${result.checks} read-only checks passed. No inquiry was submitted.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(`Contact deployment check failed: ${error.message}`); process.exitCode = 1; });
}
