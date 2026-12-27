import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';

test('CMS pages allow HTTPS article images and video files with frames restricted to supported players', async () => {
  const worker = createCmsWorker({ logger: { error() {} } });
  const response = await worker.fetch(new Request('https://admin.rayanfm.net/'), {
    ASSETS: { fetch: async () => new Response('<!doctype html><html><body>CMS</body></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }) },
  });
  assert.equal(response.status, 200);
  const policy = response.headers.get('Content-Security-Policy');
  assert.ok(policy.includes("img-src 'self' https: data: blob:;"));
  assert.ok(policy.includes('media-src https:;'));
  assert.ok(policy.includes('frame-src https://www.youtube-nocookie.com https://player.vimeo.com;'));
  assert.equal(policy.includes('frame-src https:;'), false);
  assert.match(policy, /script-src 'self' 'nonce-[A-Za-z0-9+/=]+';/u);
  assert.ok(policy.includes("object-src 'none'"));
  assert.equal(policy.includes('unsafe-inline'), false);
});
