import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { ContactStore } from '../../../server/contact/store.mjs';
import { createContactService } from '../../../server/contact/service.mjs';
import { createContactRouter } from '../../../server/contact/http.mjs';
import { handler as retiredNetlifyContact } from '../../../netlify/functions/contact.js';

const origin = 'https://rayanfm.net';
const secret = 'http-test-secret-never-use-in-production-0123456789';
const submission = overrides => ({
  submissionId: randomUUID(), category: 'general', name: 'Layla Listener',
  email: 'layla@example.com', phone: '', message: 'Please contact me about the Rayan FM schedule.', website: '',
  ...overrides,
});

async function fixture(t, routerOptions = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), 'rayan-contact-http-'));
  const clock = { value: Date.parse('2026-11-15T12:00:00Z') };
  const now = () => clock.value;
  const store = new ContactStore(directory, { now });
  const calls = [];
  const logs = [];
  const google = Object.fromEntries(['notifyStaff', 'confirmCustomer', 'ensureContact'].map(method => [method, async inquiry => {
    calls.push({ method, reference: inquiry.reference });
    return method === 'ensureContact' ? { resourceName: 'people/http-test-contact' } : { id: `${method}-http-test-message` };
  }]));
  const service = createContactService({ store, google, secret, now, logger: { error: value => logs.push(value) } });
  const app = express();
  app.use('/api/contact', createContactRouter({ service, origins: [origin], logger: { error: value => logs.push(value) }, ...routerOptions }));
  const server = createServer(app);
  t.after(async () => {
    if (server.listening) {
      server.closeAllConnections();
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
    await service.close();
    rmSync(directory, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  const port = server.address().port;
  function send(method, pathname, options = {}) {
    const { body, raw, origin: requestOrigin = origin, headers = {} } = options;
    const data = raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body);
    const requestHeaders = {
      ...(requestOrigin === null ? {} : { Origin: requestOrigin }),
      ...(data === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }),
      ...headers,
    };
    return new Promise((resolve, reject) => {
      const req = request({ hostname: '127.0.0.1', port, method, path: pathname, headers: requestHeaders, agent: false }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => {
          try {
            const text = Buffer.concat(chunks).toString('utf8');
            resolve({ status: res.statusCode, headers: res.headers, body: text ? JSON.parse(text) : null });
          }
          catch (error) { reject(error); }
        });
      });
      req.setTimeout(5000, () => req.destroy(new Error('Local HTTP test timed out')));
      req.on('error', reject);
      req.end(data);
    });
  }
  const f = {
    directory, clock, store, calls, logs, service, send,
    advance(ms) { clock.value += ms; },
    async body(overrides, options) {
      const challenge = await send('GET', '/api/contact/challenge', options);
      assert.equal(challenge.status, 200);
      f.advance(2000);
      return submission({ challengeToken: challenge.body.token, ...overrides });
    },
  };
  return f;
}

test('HTTP challenge, durable acceptance and idempotent replay return the same reference', async t => {
  const f = await fixture(t);
  const challenge = await f.send('GET', '/api/contact/challenge', { origin: null });
  assert.equal(challenge.status, 200);
  assert.equal(typeof challenge.body.token, 'string');
  assert.equal(challenge.headers['cache-control'], 'no-store');
  assert.equal(challenge.headers['x-content-type-options'], 'nosniff');
  const body = submission({ challengeToken: challenge.body.token });
  f.advance(2000);
  const accepted = await f.send('POST', '/api/contact', { body });
  assert.equal(accepted.status, 202);
  assert.equal(accepted.body.success, true);
  assert.match(accepted.body.reference, /^RFM-20261115-[A-F\d]+$/);
  const saved = f.store.db.prepare('SELECT * FROM inquiries WHERE reference=?').get(accepted.body.reference);
  assert.equal(saved.message, body.message);
  assert.equal(saved.submission_id, body.submissionId);
  f.advance(3600001);
  const replay = await f.send('POST', '/api/contact', { body: { ...body, challengeToken: 'expired-or-lost-token' } });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.body, accepted.body);
  await f.service.processPending();
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS total FROM inquiries').get().total, 1);
  assert.equal(f.calls.length, 3);
});

test('HTTP errors reject missing and cross-site origins before saving any inquiry', async t => {
  const f = await fixture(t);
  const body = await f.body();
  const missing = await f.send('POST', '/api/contact', { body, origin: null });
  assert.equal(missing.status, 415);
  assert.equal(missing.body.error, 'json_origin_required');
  for (const disallowed of ['https://attacker.example', 'https://rayanfm.net.attacker.example', 'null']) {
    const response = await f.send('POST', '/api/contact', { body, origin: disallowed });
    assert.equal(response.status, 403);
    assert.equal(response.body.error, 'origin_not_allowed');
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  }
  const blockedChallenge = await f.send('GET', '/api/contact/challenge', { origin: 'https://attacker.example' });
  assert.equal(blockedChallenge.status, 403);
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS total FROM inquiries').get().total, 0);
  assert.equal(f.calls.length, 0);
});

test('separately hosted API permits preflight and submissions only for the configured frontend', async t => {
  const f = await fixture(t);
  const preflight = await f.send('OPTIONS', '/api/contact', { headers: {
    'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type',
  } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], origin);
  assert.equal(preflight.headers['access-control-allow-methods'], 'POST');
  assert.match(preflight.headers['access-control-allow-headers'], /content-type/i);
  assert.match(preflight.headers.vary, /origin/i);
  assert.equal(preflight.headers['access-control-allow-credentials'], undefined);
  assert.equal(f.calls.length, 0);
  const challenge = await f.send('GET', '/api/contact/challenge');
  assert.equal(challenge.status, 200);
  assert.equal(challenge.headers['access-control-allow-origin'], origin);
  f.advance(2000);
  const accepted = await f.send('POST', '/api/contact', { body: submission({ challengeToken: challenge.body.token }) });
  assert.equal(accepted.status, 202);
  assert.equal(accepted.headers['access-control-allow-origin'], origin);
});

test('preflight rejects untrusted origins, unsupported methods, paths, and headers without processing work', async t => {
  const f = await fixture(t);
  for (const options of [
    { origin: 'https://attacker.example', headers: { 'Access-Control-Request-Method': 'POST' } },
    { origin: null, headers: { 'Access-Control-Request-Method': 'POST' } },
    { headers: { 'Access-Control-Request-Method': 'DELETE' } },
    { headers: { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' } },
  ]) {
    const response = await f.send('OPTIONS', '/api/contact', options);
    assert.equal(response.status, 403);
    assert.equal(response.headers['access-control-allow-methods'], undefined);
  }
  assert.equal((await f.send('OPTIONS', '/api/contact/unknown', { headers: { 'Access-Control-Request-Method': 'POST' } })).status, 403);
  const challengePreflight = await f.send('OPTIONS', '/api/contact/challenge', { headers: { 'Access-Control-Request-Method': 'GET' } });
  assert.equal(challengePreflight.status, 204);
  assert.equal(challengePreflight.headers['access-control-allow-methods'], 'GET');
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS total FROM inquiries').get().total, 0);
  assert.equal(f.calls.length, 0);
});

test('trusted Render edge IP controls challenges and limits instead of caller-supplied forwarding prefixes', async t => {
  const f = await fixture(t, { trustProxy: true, clientIpHeader: 'cf-connecting-ip' });
  const headers = { 'CF-Connecting-IP': '203.0.113.10', 'X-Forwarded-For': '192.0.2.1' };
  const first = await f.body({ email: 'edge0@example.com' }, { headers });
  const wrongIp = await f.send('POST', '/api/contact', { body: first, headers: { ...headers, 'CF-Connecting-IP': '203.0.113.11' } });
  assert.equal(wrongIp.status, 400);
  for (let index = 0; index < 10; index++) {
    const body = index === 0 ? first : await f.body({ email: `edge${index}@example.com` }, { headers });
    const response = await f.send('POST', '/api/contact', { body, headers: { ...headers, 'X-Forwarded-For': `198.51.100.${index + 1}` } });
    assert.equal(response.status, 202);
  }
  const limitedBody = await f.body({ email: 'edge10@example.com' }, { headers });
  assert.equal((await f.send('POST', '/api/contact', { body: limitedBody, headers })).status, 429);
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS total FROM inquiries').get().total, 10);
});

test('trusted X-Forwarded-For uses the proxy-added last address and ignores forged prefixes', async t => {
  const f = await fixture(t, { trustProxy: true });
  for (let index = 0; index < 10; index++) {
    const body = await f.body({ email: `proxy${index}@example.com` }, { headers: { 'X-Forwarded-For': `192.0.2.${index + 1}, 203.0.113.25` } });
    const response = await f.send('POST', '/api/contact', { body, headers: { 'X-Forwarded-For': `198.51.100.${index + 1}, 203.0.113.25` } });
    assert.equal(response.status, 202);
  }
  const body = await f.body({ email: 'proxy10@example.com' }, { headers: { 'X-Forwarded-For': '192.0.2.250, 203.0.113.25' } });
  assert.equal((await f.send('POST', '/api/contact', { body, headers: { 'X-Forwarded-For': '198.51.100.250, 203.0.113.25' } })).status, 429);
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS total FROM inquiries').get().total, 10);
});

test('malformed trusted client IP headers cannot evade socket IP rate limits', async t => {
  const f = await fixture(t, { trustProxy: true, clientIpHeader: 'cf-connecting-ip' });
  for (let index = 0; index < 30; index++) {
    assert.equal((await f.send('GET', '/api/contact/challenge', { headers: { 'CF-Connecting-IP': `invalid-${index}` } })).status, 200);
  }
  assert.equal((await f.send('GET', '/api/contact/challenge', { headers: { 'CF-Connecting-IP': '198.51.100.1, 203.0.113.1' } })).status, 429);
});

test('HTTP parser rejects wrong media types, malformed/scalar JSON and oversized bodies', async t => {
  const f = await fixture(t);
  const wrongMedia = await f.send('POST', '/api/contact', { raw: 'message=hello', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.equal(wrongMedia.status, 415);
  for (const raw of ['{invalid', '"scalar"']) {
    const invalid = await f.send('POST', '/api/contact', { raw });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error, 'invalid_json');
  }
  const array = await f.send('POST', '/api/contact', { body: [] });
  assert.equal(array.status, 400);
  assert.equal(array.body.error, 'invalid_fields');
  const oversized = await f.send('POST', '/api/contact', { body: { message: 'x'.repeat(25000) } });
  assert.equal(oversized.status, 413);
  assert.equal(oversized.body.error, 'request_too_large');
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS total FROM inquiries').get().total, 0);
  assert.equal(f.calls.length, 0);
});

test('HTTP challenges enforce age and one-use while replay remains safe', async t => {
  const f = await fixture(t);
  const challenge = await f.send('GET', '/api/contact/challenge');
  const body = submission({ challengeToken: challenge.body.token });
  const young = await f.send('POST', '/api/contact', { body });
  assert.equal(young.status, 400);
  assert.equal(young.body.error, 'invalid_challenge');
  f.advance(2000);
  assert.equal((await f.send('POST', '/api/contact', { body })).status, 202);
  const used = await f.send('POST', '/api/contact', { body: { ...body, submissionId: randomUUID() } });
  assert.equal(used.status, 400);
  assert.equal(used.body.error, 'challenge_used');
  const conflicting = await f.send('POST', '/api/contact', { body: { ...body, message: 'This is a different inquiry with a reused ID.' } });
  assert.equal(conflicting.status, 409);
  assert.equal(conflicting.body.error, 'submission_conflict');
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS total FROM inquiries').get().total, 1);
});

test('default HTTP IP handling ignores forged X-Forwarded-For values for challenges and submission limits', async t => {
  const f = await fixture(t);
  for (let index = 0; index < 10; index++) {
    const body = await f.body({ email: `listener${index}@example.com` }, { headers: { 'X-Forwarded-For': `192.0.2.${index + 1}` } });
    // Different forged header between challenge and acceptance must not change
    // which actual socket IP the signed token and rate limit use.
    const response = await f.send('POST', '/api/contact', { body, headers: { 'X-Forwarded-For': `198.51.100.${index + 1}` } });
    assert.equal(response.status, 202);
  }
  const nextBody = await f.body({ email: 'listener10@example.com' }, { headers: { 'X-Forwarded-For': '192.0.2.200' } });
  const limited = await f.send('POST', '/api/contact', { body: nextBody, headers: { 'X-Forwarded-For': '198.51.100.200' } });
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error, 'rate_limited');
  assert.equal(limited.headers['retry-after'], '3600');
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS total FROM inquiries').get().total, 10);
});

test('HTTP challenge issuance rate cannot be bypassed with forged forwarding headers', async t => {
  const f = await fixture(t);
  for (let index = 0; index < 30; index++) {
    const response = await f.send('GET', '/api/contact/challenge', { headers: { 'X-Forwarded-For': `192.0.2.${index + 1}` } });
    assert.equal(response.status, 200);
  }
  const limited = await f.send('GET', '/api/contact/challenge', { headers: { 'X-Forwarded-For': '192.0.2.254' } });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers['retry-after'], '3600');
});

test('HTTP persistence failures return a sanitized 503 and never claim acceptance or call Google', async t => {
  const f = await fixture(t);
  const body = await f.body();
  const originalAccept = f.store.accept;
  f.store.accept = () => { throw new Error('Private storage failure with customer@example.com and secret-token'); };
  const response = await f.send('POST', '/api/contact', { body });
  f.store.accept = originalAccept;
  assert.equal(response.status, 503);
  assert.deepEqual(response.body, { error: 'service_unavailable' });
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS total FROM inquiries').get().total, 0);
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.logs.map(JSON.parse), [{ event: 'contact_intake_failed' }]);
});

test('unsupported HTTP methods fail closed with allowed method metadata', async t => {
  const f = await fixture(t);
  for (const [pathname, method] of [['/api/contact', 'POST'], ['/api/contact/challenge', 'GET']]) {
    const response = await f.send('DELETE', pathname);
    assert.equal(response.status, 405);
    assert.equal(response.headers.allow, method);
    assert.equal(response.body.error, 'method_not_allowed');
  }
});

test('retired Netlify SMTP handler fails closed instead of pretending to accept messages', async () => {
  const response = await retiredNetlifyContact({ httpMethod: 'POST', body: JSON.stringify(submission()) });
  assert.equal(response.statusCode, 503);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.deepEqual(JSON.parse(response.body), { error: 'service_unavailable' });
});
