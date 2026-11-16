import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContactWorker, createWorkerGoogle } from '../server/contact/worker.mjs';
import { ContactError } from '../server/contact/errors.mjs';

const origin = 'https://rayanfm.net';
const env = {
  CONTACT_ALLOWED_ORIGINS: `${origin},https://www.rayanfm.net`, CONTACT_DB: {},
  CONTACT_CHALLENGE_SECRET: 's'.repeat(32), GOOGLE_AUTHORIZED_EMAIL: 'rayanfm90.2@gmail.com',
  GOOGLE_CLIENT_ID: 'fake-client', GOOGLE_CLIENT_SECRET: 'fake-secret', GOOGLE_REFRESH_TOKEN: 'fake-refresh',
};
const req = (path, options = {}) => new Request(`https://contact.example.com${path}`, options);
function fixture(overrides = {}) {
  const calls = [];
  const logs = [];
  const service = {
    async challenge(ip) { calls.push(['challenge', ip]); return { token: 'signed-token' }; },
    async accept(body, ip) { calls.push(['accept', body, ip]); return { reference: 'RFM-EXAMPLE', duplicate: false }; },
    async processPending() { calls.push(['process']); },
    ...overrides,
  };
  const worker = createContactWorker({ storeFactory: () => ({}), googleFactory: () => ({}), serviceFactory: () => service,
    healthCheck: async () => { calls.push(['health']); }, logger: { error: line => logs.push(line) } });
  const post = (body = { message: 'saved' }, headers = {}) => worker.fetch(req('/api/contact', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.5', ...headers }, body: JSON.stringify(body),
  }), env);
  return { worker, calls, logs, post };
}

test('Worker accepts and replays saved inquiries without starting request-lifetime Google work', async () => {
  const f = fixture();
  const response = await f.post();
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { success: true, reference: 'RFM-EXAMPLE' });
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.deepEqual(f.calls, [['accept', { message: 'saved' }, '203.0.113.5']]);
  const duplicate = fixture({ async accept() { return { reference: 'RFM-EXAMPLE', duplicate: true }; } });
  assert.equal((await duplicate.post()).status, 200);
});

test('Worker scheduled handler processes the durable queue independently', async () => {
  const f = fixture();
  await f.worker.scheduled({}, env);
  assert.deepEqual(f.calls, [['process']]);
});

test('Worker health checks database schema and missing configuration fails closed', async () => {
  const f = fixture();
  const response = await f.worker.fetch(req('/api/health'), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
  assert.deepEqual(f.calls, [['health']]);
  for (const key of ['CONTACT_DB', 'CONTACT_CHALLENGE_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_AUTHORIZED_EMAIL']) {
    assert.equal((await f.worker.fetch(req('/api/health'), { ...env, [key]: undefined })).status, 503);
  }
});

test('Worker allows exact CORS preflight routes and rejects unapproved origins and headers', async () => {
  const f = fixture();
  for (const frontend of [origin, 'https://www.rayanfm.net']) {
    const response = await f.worker.fetch(req('/api/contact', { method: 'OPTIONS', headers: {
      Origin: frontend, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type',
    } }), env);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), frontend);
    assert.equal(response.headers.get('access-control-allow-methods'), 'POST');
    assert.equal(await response.text(), '');
  }
  for (const [path, headers] of [
    ['/api/contact', { Origin: 'https://attacker.example.com', 'Access-Control-Request-Method': 'POST' }],
    ['/api/contact', { 'Access-Control-Request-Method': 'POST' }],
    ['/api/contact', { Origin: origin, 'Access-Control-Request-Method': 'GET' }],
    ['/api/contact', { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' }],
    ['/unknown', { Origin: origin, 'Access-Control-Request-Method': 'POST' }],
  ]) assert.equal((await f.worker.fetch(req(path, { method: 'OPTIONS', headers }), env)).status, 403);
  const denied = await f.post({}, { Origin: 'https://attacker.example.com' });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.has('access-control-allow-origin'), false);
  assert.equal(f.calls.length, 0);
});

test('Worker trusts only the edge IP header and uses a restrictive fallback', async () => {
  const f = fixture();
  await f.worker.fetch(req('/api/contact/challenge', { headers: { Origin: origin, 'CF-Connecting-IP': '203.0.113.8', 'X-Forwarded-For': '192.0.2.1' } }), env);
  await f.worker.fetch(req('/api/contact/challenge', { headers: { Origin: origin, 'CF-Connecting-IP': 'bad-header', 'X-Forwarded-For': '192.0.2.2' } }), env);
  assert.deepEqual(f.calls, [['challenge', '203.0.113.8'], ['challenge', 'unknown']]);
});

test('Worker limits JSON bytes even without a Content-Length header', async () => {
  const f = fixture();
  assert.equal((await f.post({ message: 'x'.repeat(24576) })).status, 413);
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(24577)); controller.close(); } });
  const response = await f.worker.fetch(req('/api/contact', { method: 'POST', duplex: 'half', body: stream,
    headers: { Origin: origin, 'Content-Type': 'application/json' } }), env);
  assert.equal(response.status, 413);
  assert.equal(f.calls.length, 0);
});

test('Worker rejects invalid JSON, encoding, missing Origin, and wrong methods before acceptance', async () => {
  const f = fixture();
  for (const [body, headers, status] of [
    ['{broken', { Origin: origin, 'Content-Type': 'application/json' }, 400],
    ['{}', { Origin: origin, 'Content-Type': 'text/plain' }, 415],
    ['{}', { 'Content-Type': 'application/json' }, 415],
    ['{}', { Origin: origin, 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }, 415],
  ]) assert.equal((await f.worker.fetch(req('/api/contact', { method: 'POST', body, headers }), env)).status, status);
  const wrong = await f.worker.fetch(req('/api/contact'), env);
  assert.equal(wrong.status, 405);
  assert.equal(wrong.headers.get('allow'), 'POST');
  assert.equal((await f.worker.fetch(req('/unknown'), env)).status, 404);
  assert.equal(f.calls.length, 0);
});

test('Worker exposes safe error codes and never logs submitted fields or secrets', async () => {
  const limited = fixture({ async accept() { throw new ContactError(429, 'rate_limited'); } });
  const response = await limited.post();
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '3600');
  const failed = fixture({ async accept() { throw new Error('private-email fake-secret fake-refresh'); } });
  const unavailable = await failed.post();
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: 'service_unavailable' });
  assert.deepEqual(failed.logs, ['{"event":"contact_intake_failed"}']);
  await assert.rejects(failed.worker.scheduled({}, { ...env, GOOGLE_REFRESH_TOKEN: '' }), /contact_worker_failed/);
});

const inquiry = { category: 'general', reference: 'RFM-EXAMPLE', createdAt: '2026-11-15T12:00:00Z', name: 'Test Person', email: 'test@example.com', phone: '', message: 'Test inquiry content' };
const googleResponse = url => new Response(JSON.stringify(url.includes('/token') ? { access_token: 'fake-access', expires_in: 3600 }
  : url.includes('/userinfo') ? { email_verified: true, email: env.GOOGLE_AUTHORIZED_EMAIL } : { id: 'message-id' }), { headers: { 'Content-Type': 'application/json' } });

test('Worker Google wrapper preserves routing, caches authorization, and caps outbound requests', async () => {
  const requests = [];
  const google = createWorkerGoogle({ env, maxRequests: 4, fetchImpl: async (url, init) => { requests.push({ url, init }); return googleResponse(url); } });
  await google.notifyStaff(inquiry);
  await google.confirmCustomer(inquiry);
  assert.equal(requests.length, 4);
  assert.ok(requests.every(item => item.init.redirect === 'manual' && item.init.signal instanceof AbortSignal));
  await assert.rejects(google.notifyStaff(inquiry), error => error.code === 'google_network_error' && error.ambiguous);
  assert.equal(requests.length, 4);
});

test('Worker Google operation deadline interrupts an external request without leaking details', async () => {
  const google = createWorkerGoogle({ env, deadlineMs: 5, fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('private network detail')), { once: true });
  }) });
  // Keep a handle alive because AbortSignal.timeout uses an unref'ed timer in Node.
  const timer = setTimeout(() => {}, 1000);
  try { await assert.rejects(google.notifyStaff(inquiry), error => error.code === 'google_network_error' && !error.message.includes('private')); }
  finally { clearTimeout(timer); }
});
