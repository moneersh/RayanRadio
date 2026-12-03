import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';

const origin = 'https://admin.rayanfm.net';
const html = '<!doctype html><html><head><script type="module" src="/assets/app.js"></script></head><body><div id="app"></div></body></html>';

function fixture({ contentType = 'text/html; charset=utf-8', body = html } = {}) {
  const calls = [];
  const worker = createCmsWorker({ logger: { error() {} } });
  const env = { ASSETS: { async fetch(request) {
    calls.push({ url: request.url, method: request.method });
    return new Response(request.method === 'HEAD' ? null : body, {
      headers: { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=3600' },
    });
  } } };
  return { calls, request: (path = '/', init) => worker.fetch(new Request(origin + path, init), env) };
}

function scriptSources(response) {
  const policy = response.headers.get('Content-Security-Policy');
  assert.ok(policy);
  assert.doesNotMatch(policy, /'unsafe-(?:inline|eval)'/);
  const directive = policy.split(';').map(value => value.trim()).find(value => value.startsWith('script-src '));
  assert.ok(directive);
  const sources = directive.split(/\s+/).slice(1);
  assert.ok(sources.includes("'self'"));
  return sources;
}

function htmlNonce(response) {
  const nonceSources = scriptSources(response).filter(source => source.startsWith("'nonce-"));
  assert.equal(nonceSources.length, 1);
  const match = nonceSources[0].match(/^'nonce-([A-Za-z0-9+/_-]+={0,2})'$/);
  assert.ok(match, 'The HTML policy must carry a valid CSP nonce source');
  assert.ok(Buffer.from(match[1], 'base64').length >= 16, 'The nonce must contain at least 128 bits');
  return match[1];
}

function securityHeaders(response) {
  assert.ok(response.headers.get('Cache-Control').split(',').map(value => value.trim()).includes('no-store'));
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(response.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(response.headers.get('Referrer-Policy'), 'same-origin');
  assert.match(response.headers.get('X-Robots-Tag'), /\bnoindex\b/);
  const policy = response.headers.get('Content-Security-Policy');
  for (const directive of ["default-src 'self'", "style-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'", "object-src 'none'"]) {
    assert.ok(policy.split(';').map(value => value.trim()).includes(directive));
  }
}

test('each HTML response gets a fresh CSP nonce without changing the application HTML or security headers', async () => {
  const context = fixture();
  const nonces = new Set();
  for (let index = 0; index < 3; index++) {
    const response = await context.request();
    assert.equal(response.status, 200);
    nonces.add(htmlNonce(response));
    securityHeaders(response);
    assert.equal(await response.text(), html);
  }
  assert.equal(nonces.size, 3, 'HTML responses must not reuse their nonce');
  assert.deepEqual(context.calls, Array.from({ length: 3 }, () => ({ url: origin + '/', method: 'GET' })));
});

test('HTML nonces cover SPA fallback paths and HEAD responses', async () => {
  const context = fixture();
  const get = await context.request('/analytics/radio');
  const head = await context.request('/analytics/radio', { method: 'HEAD' });
  assert.equal(get.status, 200);
  assert.equal(head.status, 200);
  assert.notEqual(htmlNonce(get), htmlNonce(head));
  securityHeaders(get);
  securityHeaders(head);
  assert.equal(await get.text(), html);
  assert.equal(await head.text(), '');
  assert.deepEqual(context.calls, [
    { url: origin + '/analytics/radio', method: 'GET' },
    { url: origin + '/analytics/radio', method: 'HEAD' },
  ]);
});

test('HTML content types are recognized regardless of case or charset parameters', async () => {
  for (const contentType of ['text/html', 'TEXT/HTML; CHARSET=UTF-8', 'text/html;charset=utf-8']) {
    const response = await fixture({ contentType }).request();
    htmlNonce(response);
    assert.equal(await response.text(), html);
  }
});

test('JavaScript, CSS and JSON errors retain the nonce-free CSP', async () => {
  for (const [path, contentType, body] of [
    ['/assets/app.js', 'application/javascript; charset=utf-8', 'window.appReady = true;'],
    ['/assets/app.css', 'text/css', 'body { color: navy; }'],
  ]) {
    const response = await fixture({ contentType, body }).request(path);
    assert.ok(scriptSources(response).every(source => !source.startsWith("'nonce-")));
    securityHeaders(response);
    assert.equal(await response.text(), body);
  }
  const context = fixture();
  const response = await context.request('/api/unknown');
  assert.equal(response.status, 404);
  assert.match(response.headers.get('Content-Type'), /^application\/json\b/);
  assert.ok(scriptSources(response).every(source => !source.startsWith("'nonce-")));
  securityHeaders(response);
  assert.deepEqual(await response.json(), { error: 'not_found' });
  assert.deepEqual(context.calls, []);
});
