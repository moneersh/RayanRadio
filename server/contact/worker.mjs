import { isIP } from 'node:net';
import { ContactError } from './errors.mjs';
import { CONTACT_SENDER, createGoogleClient } from './google.mjs';
import { D1ContactStore } from './d1-store.mjs';
import { createWorkerContactService } from './worker-service.mjs';

// Each Google operation has a wall-clock deadline shorter than the D1 lease.
// A shared request cap also leaves room under Workers Free's subrequest limit.
export function createWorkerGoogle({ env, fetchImpl = globalThis.fetch, deadlineMs = 45000, maxRequests = 40 } = {}) {
  let operationSignal;
  let requests = 0;
  const google = createGoogleClient({ env, timeoutMs: 12000, fetchImpl: (url, init) => {
    if (++requests > maxRequests || operationSignal?.aborted) throw new Error('google_operation_limit');
    // Workers supports manual/follow, but not Node's error redirect mode.
    // Manual keeps OAuth credentials from following a redirected request.
    return fetchImpl(url, { ...init, redirect: 'manual', signal: AbortSignal.any([init.signal, operationSignal].filter(Boolean)) });
  } });
  return Object.fromEntries(['notifyStaff', 'confirmCustomer', 'ensureContact'].map(method => [method, async inquiry => {
    operationSignal = AbortSignal.timeout(deadlineMs);
    try { return await google[method](inquiry); }
    finally { operationSignal = undefined; }
  }]));
}

function configuredOrigins(env) {
  const origins = (env.CONTACT_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
  if (!origins.length) throw new Error('contact_not_configured');
  for (const origin of origins) {
    const url = new URL(origin);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.origin !== origin || (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))) throw new Error('contact_not_configured');
  }
  return new Set(origins);
}

function assertConfigured(env) {
  if (!env.CONTACT_DB || env.GOOGLE_AUTHORIZED_EMAIL !== CONTACT_SENDER
    || !['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'].every(key => typeof env[key] === 'string' && env[key].trim())
    || typeof env.CONTACT_CHALLENGE_SECRET !== 'string' || env.CONTACT_CHALLENGE_SECRET.length < 32) throw new Error('contact_not_configured');
}

async function readBody(request) {
  const length = request.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length) > 24576)) throw new ContactError(413, 'request_too_large');
  if (!request.body) throw new ContactError(400, 'invalid_json');
  const reader = request.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 24576) { await reader.cancel(); throw new ContactError(413, 'request_too_large'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new ContactError(400, 'invalid_json'); }
}

export function createContactWorker({
  storeFactory = env => new D1ContactStore(env.CONTACT_DB),
  serviceFactory = options => createWorkerContactService(options),
  googleFactory = env => createWorkerGoogle({ env }),
  healthCheck = async env => {
    const row = await env.CONTACT_DB.prepare('SELECT id FROM worker_lock WHERE id = 1').first();
    if (!row) throw new Error('contact_database_unavailable');
  },
  logger = console,
} = {}) {
  const service = env => serviceFactory({ store: storeFactory(env), google: googleFactory(env), secret: env.CONTACT_CHALLENGE_SECRET, logger });
  return {
    async fetch(request, env) {
      const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin' });
      const respond = (data, status = 200) => {
        if (status === 204) return new Response(null, { status, headers });
        headers.set('Content-Type', 'application/json; charset=utf-8');
        return new Response(JSON.stringify(data), { status, headers });
      };
      try {
        const path = new URL(request.url).pathname;
        const origin = request.headers.get('origin');
        const allowed = configuredOrigins(env);
        if (origin && !allowed.has(origin)) throw new ContactError(403, 'origin_not_allowed');
        if (origin) headers.set('Access-Control-Allow-Origin', origin);
        if (request.method === 'OPTIONS') {
          const method = path === '/api/contact' ? 'POST' : path === '/api/contact/challenge' ? 'GET' : null;
          const requested = (request.headers.get('access-control-request-headers') || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
          if (!origin || !method || request.headers.get('access-control-request-method') !== method || requested.some(value => !['accept', 'content-type'].includes(value))) throw new ContactError(403, 'preflight_not_allowed');
          headers.set('Access-Control-Allow-Methods', method);
          headers.set('Access-Control-Allow-Headers', 'Content-Type, Accept');
          headers.set('Access-Control-Max-Age', '600');
          return respond(null, 204);
        }
        if (!['/api/health', '/api/contact', '/api/contact/challenge'].includes(path)) return respond({ error: 'not_found' }, 404);
        const expected = path === '/api/contact' ? 'POST' : 'GET';
        if (request.method !== expected) { headers.set('Allow', expected); return respond({ error: 'method_not_allowed' }, 405); }
        assertConfigured(env);
        if (path === '/api/health') { await healthCheck(env); return respond({ status: 'ok' }); }
        // Cloudflare overwrites CF-Connecting-IP. Ignore caller-controlled XFF.
        // A missing edge address shares one restrictive bucket, including locally.
        const candidate = request.headers.get('cf-connecting-ip');
        const ip = candidate && isIP(candidate) ? candidate : 'unknown';
        if (path.endsWith('/challenge')) return respond(await service(env).challenge(ip));
        if (!origin || request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
          || request.headers.has('content-encoding')) throw new ContactError(415, 'json_origin_required');
        const result = await service(env).accept(await readBody(request), ip);
        // Scheduled processing survives request termination and retries failures.
        return respond({ success: true, reference: result.reference }, result.duplicate ? 200 : 202);
      } catch (error) {
        if (error instanceof ContactError) {
          if (error.status === 429) headers.set('Retry-After', '3600');
          return respond({ error: error.code }, error.status);
        }
        logger.error(JSON.stringify({ event: 'contact_intake_failed' }));
        return respond({ error: 'service_unavailable' }, 503);
      }
    },
    async scheduled(_event, env) {
      try {
        assertConfigured(env);
        configuredOrigins(env);
        await service(env).processPending();
      } catch {
        logger.error(JSON.stringify({ event: 'contact_worker_failed' }));
        throw new Error('contact_worker_failed');
      }
    },
  };
}

export default createContactWorker();
