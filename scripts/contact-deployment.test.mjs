import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { verifyContactDeployment } from './check-contact-deployment.mjs';

const base = 'https://contact-api.example.com';
const token = 'test-challenge-do-not-print';
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
});

function fixture(override = () => undefined) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    const request = { url, ...init };
    requests.push(request);
    const custom = override(request);
    if (custom !== undefined) return custom;
    if (url.endsWith('/api/health')) return json({ status: 'ok' });
    if (init.method === 'GET') return json({ token }, 200, { 'Access-Control-Allow-Origin': init.headers.Origin });
    return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': init.headers.Origin,
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
    } });
  };
  return { fetchImpl, requests };
}

test('checks health, challenges and preflights for both Pages origins without submitting anything', async () => {
  const f = fixture();
  const result = await verifyContactDeployment(`${base}/`, f);
  assert.deepEqual(result, { origin: base, origins: ['https://rayanfm.net', 'https://www.rayanfm.net'], checks: 5 });
  assert.equal(JSON.stringify(result).includes(token), false);
  assert.deepEqual(f.requests.map(item => item.method), ['GET', 'GET', 'OPTIONS', 'GET', 'OPTIONS']);
  for (const request of f.requests) {
    assert.equal(request.body, undefined);
    assert.equal(request.redirect, 'error');
    assert.equal(request.cache, 'no-store');
    assert.ok(request.signal instanceof AbortSignal);
    assert.equal(new URL(request.url).origin, base);
  }
  for (const frontend of result.origins) {
    const requests = f.requests.filter(item => item.headers.Origin === frontend);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].headers['Access-Control-Request-Method'], 'POST');
    assert.equal(requests[1].headers['Access-Control-Request-Headers'], 'content-type');
  }
});

test('supports an explicit list of exact frontend origins', async () => {
  const f = fixture();
  const result = await verifyContactDeployment(base, { ...f, origins: ['https://preview.example.com'] });
  assert.equal(result.checks, 3);
  assert.equal(f.requests[1].headers.Origin, 'https://preview.example.com');
});

for (const [label, value] of [
  ['missing setting', undefined], ['empty setting', ''], ['relative URL', '/api'],
  ['HTTP URL', 'http://contact-api.example.com'], ['credentials', 'https://user:password@example.com'],
  ['URL path', `${base}/api`], ['query', `${base}?token=private`], ['fragment', `${base}#fragment`],
  ['localhost', 'https://localhost'], ['loopback IPv4', 'https://127.0.0.1'],
  ['numeric loopback', 'https://2130706433'], ['loopback IPv6', 'https://[::1]'],
  ['private IPv4', 'https://192.168.1.10'], ['link-local IPv4', 'https://169.254.1.1'],
  ['private IPv6', 'https://[fd00::1]'], ['local hostname', 'https://backend.local'],
]) {
  test(`rejects ${label} before any network request`, async () => {
    const f = fixture();
    await assert.rejects(verifyContactDeployment(value, f), /public HTTPS backend origin.*VITE_CONTACT_API_BASE_URL/);
    assert.equal(f.requests.length, 0);
  });
}

test('rejects the actual GitHub Pages API failure shape: HTTP 404 with HTML', async () => {
  const f = fixture(() => new Response('<title>Redirecting... | Rayan FM</title>', { status: 404, headers: { 'Content-Type': 'text/html' } }));
  await assert.rejects(verifyContactDeployment(base, f), /GET \/api\/health returned HTTP 404/);
  assert.equal(f.requests.length, 1);
});

test('rejects a successful static SPA response in place of the health endpoint', async () => {
  const f = fixture(() => new Response('<div id="app"></div>', { headers: { 'Content-Type': 'text/html' } }));
  await assert.rejects(verifyContactDeployment(base, f), /Health check must return JSON/);
});

test('rejects malformed health JSON and an unhealthy status', async () => {
  const malformed = fixture(() => new Response('{broken', { headers: { 'Content-Type': 'application/json' } }));
  await assert.rejects(verifyContactDeployment(base, malformed), /invalid JSON/);
  const unhealthy = fixture(() => json({ status: 'private-internal-detail' }));
  await assert.rejects(verifyContactDeployment(base, unhealthy), error => error.message === 'Health check did not report status ok.');
});

test('redacts network error details and does not retry requests', async () => {
  const f = fixture(() => { throw new Error('sensitive network detail'); });
  await assert.rejects(verifyContactDeployment(base, f), error => /could not be reached/.test(error.message) && !error.message.includes('sensitive'));
  assert.equal(f.requests.length, 1);
});

test('rejects a missing challenge endpoint after a healthy health check', async () => {
  const f = fixture(request => request.url.endsWith('/challenge') ? new Response('missing', { status: 404 }) : undefined);
  await assert.rejects(verifyContactDeployment(base, f), /GET \/api\/contact\/challenge returned HTTP 404/);
  assert.equal(f.requests.some(item => item.method === 'POST'), false);
});

for (const allowed of ['*', 'https://attacker.example.com', null]) {
  test(`rejects challenge CORS when allowed origin is ${allowed ?? 'missing'}`, async () => {
    const f = fixture(request => request.url.endsWith('/challenge') ? json({ token }, 200, allowed ? { 'Access-Control-Allow-Origin': allowed } : {}) : undefined);
    await assert.rejects(verifyContactDeployment(base, f), /Challenge response must allow the exact frontend origin/);
  });
}

test('checks the www origin separately instead of accepting only the apex origin', async () => {
  const f = fixture(request => request.headers.Origin === 'https://www.rayanfm.net' ? json({ token }, 200, { 'Access-Control-Allow-Origin': 'https://rayanfm.net' }) : undefined);
  await assert.rejects(verifyContactDeployment(base, f), /exact frontend origin https:\/\/www\.rayanfm\.net/);
});

test('rejects an empty challenge token without including its response in the error', async () => {
  const f = fixture(request => request.url.endsWith('/challenge') ? json({ token: '', private: 'do-not-print' }, 200, { 'Access-Control-Allow-Origin': request.headers.Origin }) : undefined);
  await assert.rejects(verifyContactDeployment(base, f), error => error.message === 'Challenge response did not contain a token.');
});

test('requires HTTP 204 from the POST preflight', async () => {
  const f = fixture(request => request.method === 'OPTIONS' ? new Response(null, { status: 200 }) : undefined);
  await assert.rejects(verifyContactDeployment(base, f), /preflight must return HTTP 204/);
});

for (const [label, headers] of [
  ['wrong allowed origin', { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' }],
  ['missing POST permission', { 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': 'Content-Type' }],
  ['missing Content-Type permission', { 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Accept' }],
]) {
  test(`rejects preflight ${label}`, async () => {
    const f = fixture(request => request.method === 'OPTIONS' ? new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': request.headers.Origin, ...headers } }) : undefined);
    await assert.rejects(verifyContactDeployment(base, f), /Contact preflight/);
    assert.equal(f.requests.some(item => item.method === 'POST'), false);
  });
}

test('CLI fails clearly when the repository setting is missing', () => {
  const result = spawnSync(process.execPath, ['scripts/check-contact-deployment.mjs'], { encoding: 'utf8', env: { ...process.env, VITE_CONTACT_API_BASE_URL: '' } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Set the GitHub repository variable VITE_CONTACT_API_BASE_URL/);
  assert.equal(result.stdout, '');
});
